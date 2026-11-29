// import { useEffect, useRef, useState } from "react";

// export default function VideoHost({ socket }) {
//   const videoRef = useRef(null);
//   const [mode, setMode] = useState("host"); // "host" | "reveal"
//   const [videoSrc, setVideoSrc] = useState(null);

//   const CDN = import.meta.env.VITE_CDN || "";

//   useEffect(() => {
//     if (!socket) return;

//     const onSync = (msg) => {
//       const { startEpoch, serverTime, duration } = msg;
//       const now = Date.now();
//       const skew = now - serverTime;
//       const elapsed = (now - startEpoch + skew) % duration;
//       if (videoRef.current && mode === "host") {
//         videoRef.current.currentTime = elapsed / 1000;
//         videoRef.current.play();
//       }
//     };

//     const onReveal = (msg) => {
//       const { outcome, serverTime, duration } = msg;
//       const src = `/assets/results/${outcome.bottom}/${outcome.top}+${outcome.bottom}.mp4`;
//       setVideoSrc(src);
//       setMode("reveal");

//       const now = Date.now();
//       const elapsed = (now - serverTime) / 1000;
//       if (videoRef.current) {
//         videoRef.current.currentTime = elapsed;
//         videoRef.current.play();
//       }

//       setTimeout(() => {
//         setMode("host");
//         setVideoSrc(null);
//       }, Math.max(0, duration - (now - serverTime)));
//     };

//     socket.on("video_sync", onSync);
//     socket.on("reveal_start", onReveal);
//     return () => {
//       socket.off("video_sync", onSync);
//       socket.off("reveal_start", onReveal);
//     };
//   }, [socket, mode]);

//   return (
//     <div className="relative w-full h-[100vh] flex items-center justify-center bg-black">
//       <video
//         ref={videoRef}
//         src={
//           mode === "host"
//             ? CDN
//               ? `${CDN}/assets/host.mp4`
//               : "/assets/Intial.mp4"
//             : videoSrc
//         }
//         className="w-full h-full object-cover"
//         muted
//         playsInline
//         loop={mode === "host"}
//         autoPlay
//       />
//     </div>
//   );
// }

import { useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import * as mediasoupClient from "mediasoup-client";

const FALLBACK_WS = (
  import.meta.env.VITE_WS ||
  import.meta.env.VITE_API ||
  "http://localhost:8000"
).replace(/\/+$/, "");
const STREAM_WS = import.meta.env.VITE_STREAM_WS || `${FALLBACK_WS}/stream`;

export default function VideoHost({ socket }) {
  const videoRef = useRef(null);
  const [showPlay, setShowPlay] = useState(false);

  useEffect(() => {
    let streamSocket;
    let cancelled = false;
    let device;
    let recvTransport;
    let videoConsumer;
    const mediaStream = new MediaStream();

    (async () => {
      try {
        // 0) connect to broadcaster
        streamSocket = io(STREAM_WS, { transports: ["websocket"] });
        await new Promise((res, rej) => {
          streamSocket.on("connect", res);
          streamSocket.on("connect_error", rej);
        });
        if (cancelled) return;

        // 1) router caps
        const routerRtpCapabilities = await new Promise((resolve) => {
          streamSocket.emit("getRouterRtpCapabilities", resolve);
        });

        // 2) device
        device = new mediasoupClient.Device();
        await device.load({ routerRtpCapabilities });

        // 3) create recv transport (server)
        const transportInfo = await new Promise((resolve) => {
          streamSocket.emit("createRecvTransport", resolve);
        });
        if (transportInfo?.error) throw new Error(transportInfo.error);

        // 4) create recv transport (client)
        recvTransport = device.createRecvTransport({
          id: transportInfo.id,
          iceParameters: transportInfo.iceParameters,
          iceCandidates: transportInfo.iceCandidates,
          dtlsParameters: transportInfo.dtlsParameters,
        });

        recvTransport.on("connectionstatechange", (state) => {
          console.log("[VideoHost] WebRTC state:", state);
          if (state === "failed" || state === "disconnected") {
            setShowPlay(true);
          }
        });

        recvTransport.on("connect", ({ dtlsParameters }, callback, errback) => {
          streamSocket.emit("connectRecvTransport", { dtlsParameters }, (resp) => {
            if (resp?.connected) callback();
            else errback(new Error(resp?.error || "connectRecvTransport failed"));
          });
        });

        // 5) ask server to create consumers
        const consumeInfo = await new Promise((resolve) => {
          streamSocket.emit(
            "consume",
            { rtpCapabilities: device.rtpCapabilities },
            resolve
          );
        });
        if (consumeInfo?.error) throw new Error(consumeInfo.error);

        // 6) local consumers
        videoConsumer = await recvTransport.consume({
          id: consumeInfo.video.id,
          producerId: consumeInfo.video.producerId,
          kind: consumeInfo.video.kind,
          rtpParameters: consumeInfo.video.rtpParameters,
        });

        mediaStream.addTrack(videoConsumer.track);

        if (videoRef.current) {
          videoRef.current.srcObject = mediaStream;
        }

        // 7) resume server-side consumers first
        await new Promise((resolve) => streamSocket.emit("resume", resolve));

        // 8) try autoplay muted (video only)
        if (videoRef.current) {
          videoRef.current.muted = true;
          try {
            await videoRef.current.play();
            setShowPlay(false);
          } catch {
            setShowPlay(true); // user gesture required
          }
        }
      } catch (e) {
        console.error("[VideoHost] error:", e);
        setShowPlay(true);
      }
    })();

    return () => {
      cancelled = true;
      try {
        videoConsumer?.close();
        recvTransport?.close();
        streamSocket?.disconnect();
      } catch {}
    };
  }, []);

  useEffect(() => {
    if (!socket || !videoRef.current) return;
    const onReveal = () => {
      // try to kick the element in case it’s stalled at GOP boundary
      videoRef.current.play().catch(() => setShowPlay(true));
    };
    socket.on("reveal_start", onReveal);
    return () => socket.off("reveal_start", onReveal);
  }, [socket]);

  // Also recover from browser stalls
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const recover = () => v.play().catch(() => setShowPlay(true));
    v.addEventListener("waiting", recover);
    v.addEventListener("stalled", recover);
    v.addEventListener("suspend", recover);
    return () => {
      v.removeEventListener("waiting", recover);
      v.removeEventListener("stalled", recover);
      v.removeEventListener("suspend", recover);
    };
  }, []);

  const handlePlay = async () => {
    if (!videoRef.current) return;
    try {
      videoRef.current.muted = true;
      await videoRef.current.play();
      setShowPlay(false);
    } catch (e) {
      console.error("manual play failed", e);
    }
  };

  // Keep the same container sizing/styling as before
  return (
    <div className="relative w-full h-[100vh] flex items-center justify-center bg-black">
      <video
        ref={videoRef}
        className="w-full h-full object-cover"
        playsInline
        muted
        autoPlay
      />
      {showPlay && (
        <button
          onClick={handlePlay}
          className="absolute left-1/2 -translate-x-1/2 bottom-20 px-4 py-2 rounded-xl bg-white text-black"
        >
          ▶️ Play
        </button>
      )}
    </div>
  );
}
