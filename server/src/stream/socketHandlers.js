// src/stream/socketHandlers.js
import {
  createWebRtcTransport,
  getProducers,
  getRouterRtpCapabilities,
  routerCanConsume,
} from "./mediasoup.js";

// Track all active video consumers to request keyframes on content switch
const allVideoConsumers = new Set();

export function registerStreamNamespace(io) {
  const nsp = io.of("/stream");

  nsp.on("connection", async (socket) => {
    console.log("[stream] client connected", socket.id);

    socket.on("getRouterRtpCapabilities", (cb) => {
      cb(getRouterRtpCapabilities());
    });

    socket.on("createRecvTransport", async (cb) => {
      try {
        const transport = await createWebRtcTransport();
        socket.data.recvTransport = transport;
        transport.appData = { peerId: socket.id, direction: "recv" };

        cb({
          id: transport.id,
          iceParameters: transport.iceParameters,
          iceCandidates: transport.iceCandidates,
          dtlsParameters: transport.dtlsParameters,
        });

        transport.on(
          "icestatechange",
          (iceState) => console.log(`[stream] ICE state (${socket.id}):`, iceState)
        );
        transport.on("dtlsstatechange", (dtlsState) => {
          console.log(`[stream] DTLS state (${socket.id}):`, dtlsState);
          if (dtlsState === "closed") transport.close();
        });
      } catch (e) {
        console.error("[stream] createRecvTransport error", e);
        cb({ error: e.message });
      }
    });

    socket.on("connectRecvTransport", async ({ dtlsParameters }, cb) => {
      try {
        const transport = socket.data.recvTransport;
        await transport.connect({ dtlsParameters });
        cb({ connected: true });
      } catch (e) {
        cb({ connected: false, error: e.message });
      }
    });

    socket.on("consume", async ({ rtpCapabilities }, cb) => {
      try {
        const transport = socket.data.recvTransport;
        const { videoProducer } = getProducers();

        // ✅ call canConsume on the router (not the transport)
        if (
          !routerCanConsume({
            producerId: videoProducer.id,
            rtpCapabilities,
          })
        ) {
          return cb({ error: "Cannot consume with given rtpCapabilities" });
        }

        const videoConsumer = await transport.consume({
          producerId: videoProducer.id,
          rtpCapabilities,
          paused: true,
        });

        socket.data.videoConsumer = videoConsumer;
        allVideoConsumers.add(videoConsumer);
        const cleanup = () => allVideoConsumers.delete(videoConsumer);
        videoConsumer.on("transportclose", cleanup);
        videoConsumer.on("producerclose", cleanup);

        cb({
          video: {
            id: videoConsumer.id,
            producerId: videoProducer.id,
            kind: videoConsumer.kind,
            rtpParameters: videoConsumer.rtpParameters,
          },
        });
      } catch (e) {
        console.error("[stream] consume error", e);
        cb({ error: e.message });
      }
    });

    socket.on("resume", async (cb) => {
      try {
        await socket.data.videoConsumer?.resume();
        socket.data.videoConsumer?.requestKeyFrame().catch(() => {});
        cb({ ok: true });
      } catch (e) {
        cb({ ok: false, error: e.message });
      }
    });

    socket.on("disconnect", () => {
      try {
        socket.data.videoConsumer?.close();
        socket.data.recvTransport?.close();
        if (socket.data.videoConsumer) allVideoConsumers.delete(socket.data.videoConsumer);
      } catch {}
      console.log("[stream] client disconnected", socket.id);
    });
  });

  return nsp;
}

// Request keyframe from all connected video consumers (sends PLI to producer)
export function requestAllKeyFrames() {
  for (const c of Array.from(allVideoConsumers)) {
    try {
      c.requestKeyFrame().catch(() => {});
    } catch {}
  }
}
