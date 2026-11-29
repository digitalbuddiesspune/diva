// src/stream/mediasoup.js
import * as mediasoup from "mediasoup";
import { requestAllKeyFrames } from "./socketHandlers.js";
import {
  bindEncoderToTransports,
  playRevealOnce,
  setDefaultHost,
} from "./ffmpeg.js";

let worker, router;
let videoPlainTransport;
let videoProducer;

export async function initBroadcaster() {
  worker = await mediasoup.createWorker({
    rtcMinPort: Number(process.env.RTC_MIN_PORT || 40000),
    rtcMaxPort: Number(process.env.RTC_MAX_PORT || 49999),
  });
  worker.on("died", () => {
    console.error("[mediasoup] worker died, exiting in 2s...");
    setTimeout(() => process.exit(1), 2000);
  });

  router = await worker.createRouter({
    mediaCodecs: [
      {
        kind: "video",
        mimeType: "video/H264",
        clockRate: 90000,
        parameters: {
          "packetization-mode": 1,
          // Use H.264 Main profile level 3.1 for better quality vs baseline
          "profile-level-id": "42e01f",
          "level-asymmetry-allowed": 1,
        },
        rtcpFeedback: [
          { type: "nack" },
          { type: "nack", parameter: "pli" },
          { type: "ccm", parameter: "fir" },
          { type: "goog-remb" },
          { type: "transport-cc" },
        ],
        preferredPayloadType: 102,
      },
    ],
  });

  videoPlainTransport = await router.createPlainTransport({
    listenIp: {
      ip: process.env.STREAM_BIND_IP || "127.0.0.1",
      announcedIp: process.env.STREAM_ANNOUNCED_IP || null,
    },
    rtcpMux: false,
    comedia: true,
  });

  console.log(
    "[stream] Video RTP:",
    videoPlainTransport.tuple.localPort,
    "RTCP:",
    videoPlainTransport.rtcpTuple.localPort
  );
  const videoPt = 102;
  const videoSsrc = 22222222;

  videoProducer = await videoPlainTransport.produce({
    kind: "video",
    rtpParameters: {
      codecs: [
        {
          mimeType: "video/H264",
          clockRate: 90000,
          payloadType: videoPt,
          parameters: {
            "packetization-mode": 1,
            // Match router profile (Main@L3.1)
            "profile-level-id": "42e01f",
            "level-asymmetry-allowed": 1,
          },
        },
      ],
      encodings: [{ ssrc: videoSsrc }],
    },
  });
  // 🔗 Bind the persistent encoder to mediasoup RTP ports once
  bindEncoderToTransports({
    host: "127.0.0.1",
    vRtpPort: videoPlainTransport.tuple.localPort,
    vRtcpPort: videoPlainTransport.rtcpTuple.localPort,
    videoPt,
    videoSsrc,
  });

  // Set default host path; round.js will control when host/reveal play.
  const hostPath = process.env.INPUT_HOST || "./assets/host.mp4";
  setDefaultHost(hostPath);
}

export async function playVideo(path) {
  // Start reveal now and get a promise that resolves once host resumes
  const revealEnded = playRevealOnce(path);
  // Nudge keyframes shortly after switch so the IDR belongs to reveal,
  // avoiding a brief host-IDR flash at the boundary.
  // Keyframes are handled by FFmpeg encoder settings (-force_key_frames source)
  // so we avoid server-side PLI requests here.
  try {
    // Ask for an IDR immediately so late joiners resync fast,
    // then repeat once after the reveal stream is fully flowing to
    // avoid blurred P-frame decoding without reintroducing the
    // fast-forward artefact we saw with tight PLI spam.
    requestAllKeyFrames();
    setTimeout(() => requestAllKeyFrames(), 500);
  } catch {}
  return revealEnded;
}

export function getRouterRtpCapabilities() {
  return router.rtpCapabilities;
}
export async function createWebRtcTransport() {
  return router.createWebRtcTransport({
    listenIps: [
      {
        ip: process.env.STREAM_BIND_IP || "127.0.0.1",
        announcedIp: process.env.STREAM_ANNOUNCED_IP || null,
      },
    ],
    enableUdp: true,
    enableTcp: true,
    preferUdp: true,
    // Allow higher starting bitrate so clients ramp quickly
    initialAvailableOutgoingBitrate: 6_000_000,
  });
}
export function getProducers() {
  return { videoProducer };
}
export function routerCanConsume(p) {
  return router.canConsume(p);
}

// Wait until PlainTransport (comedia) sees incoming RTP from FFmpeg feeder,
// then nudge an IDR to ensure clients can start cleanly.
export async function waitForStreamReady({ timeoutMs = 5000 } = {}) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const tuple = videoPlainTransport?.tuple;
      const rtcp = videoPlainTransport?.rtcpTuple;
      if (tuple?.remoteIp && rtcp?.remoteIp) break;
    } catch {}
    await sleep(50);
  }
  // Do not send PLI here; ffmpeg starts reveal with a keyframe.
}

// Graceful shutdown of mediasoup resources to avoid leaks
export async function shutdownMediasoup() {
  try {
    if (videoProducer && !videoProducer.closed) {
      try { videoProducer.close(); } catch {}
    }
  } catch {}
  try {
    if (videoPlainTransport && !videoPlainTransport.closed) {
      try { videoPlainTransport.close(); } catch {}
    }
  } catch {}
  try {
    if (router && !router.closed) {
      try { router.close(); } catch {}
    }
  } catch {}
  try {
    if (worker) {
      try { await worker.close(); } catch {}
    }
  } catch {}
  worker = undefined;
  router = undefined;
  videoPlainTransport = undefined;
  videoProducer = undefined;
}
