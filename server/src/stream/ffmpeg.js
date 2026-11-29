// src/stream/ffmpeg.js
import { spawn } from "child_process";
import dotenv from "dotenv";
dotenv.config();

let encoder = null; // persistent encoder -> mediasoup RTP
let feeder = null; // short-lived source -> UDP feed
let switchLock = Promise.resolve();

const V_LOCAL_BASE = Number(process.env.V_LOCAL_BASE || 62000);

// Local UDP ingest for the encoder (single TS carrying VIDEO only)
const FEED_HOST = "127.0.0.1";
const FEED_V_PORT = Number(process.env.FEED_V_PORT || 52100);
const FEED_FIFO_SIZE = Number(process.env.FEED_FIFO_SIZE || 2_000_000);

const parseDimension = (value, fallback) => {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return n % 2 === 0 ? n : n - 1; // enforce even for yuv420p compatibility
};

const SCALE_DISABLED = process.env.VDISABLE_SCALE === "1";
const TARGET_WIDTH = SCALE_DISABLED
  ? 0
  : parseDimension(process.env.VWIDTH, 1280);
const TARGET_HEIGHT = SCALE_DISABLED
  ? 0
  : parseDimension(process.env.VHEIGHT, 720);
const MAINTAIN_ASPECT = process.env.VMAINTAIN_ASPECT !== "0";

// Small helper
// function spawnFFmpeg(args, { label = "ffmpeg", stdio = "inherit" } = {}) {
//   const child = spawn("ffmpeg", args, { stdio });
//   child.once("close", (code) =>
//     console.log(`[${label}] exited with code`, code)
//   );
//   return child;
// }

function spawnFFmpeg(args, { label = "ffmpeg" } = {}) {
  const child = spawn("ffmpeg", args, {
    stdio: ["ignore", "ignore", "pipe"],
  });
  let stderrTail = "";
  child.stderr?.on("data", (chunk) => {
    stderrTail = (stderrTail + chunk.toString()).slice(-1000);
  });
  child.on("error", (err) => {
    console.error(`[${label}] spawn error:`, err?.message || err);
  });
  child.once("close", (code, signal) => {
    if (code && code !== 0 && signal !== "SIGTERM" && signal !== "SIGKILL") {
      console.error(`[${label}] exited (${code}): ${stderrTail.trim()}`);
    }
  });
  return child;
}

function rtpUrl({ host, rtpPort, rtcpPort, localBase }) {
  return (
    `rtp://${host}:${rtpPort}` +
    `?rtcpport=${rtcpPort}` +
    `&pkt_size=1200` +
    `&localrtpport=${localBase}` +
    `&localrtcpport=${localBase + 1}`
  );
}

/**
 * Start the persistent encoder that:
 *  - reads one local UDP TS (FEED_V_PORT) carrying BOTH video+audio
 *  - encodes H.264 (PT=videoPt) and Opus (PT=audioPt)
 *  - outputs RTP to mediasoup PlainTransports
 */
export function startEncoder({
  host,
  vRtpPort,
  vRtcpPort,
  videoPt,
  videoSsrc,
}) {
  if (encoder) return; // already running

  const vOut = rtpUrl({
    host,
    rtpPort: vRtpPort,
    rtcpPort: vRtcpPort,
    localBase: V_LOCAL_BASE,
  });

  const GOP = String(process.env.GOP || 30);
  const VIDEO_PRESET = process.env.VPRESET || "fast";
  const VIDEO_PROFILE = process.env.VPROFILE || "high";
  const VIDEO_BITRATE = process.env.VBITRATE || "6000k";
  const VIDEO_MAXRATE = process.env.VMAXRATE || VIDEO_BITRATE;
  const VIDEO_BUFSIZE = process.env.VBUFSIZE || "12000k";
  const VIDEO_CRF = process.env.VCRF;

  const videoFilters = [];
  if (TARGET_WIDTH > 0 && TARGET_HEIGHT > 0) {
    if (MAINTAIN_ASPECT) {
      videoFilters.push(
        `scale=${TARGET_WIDTH}:${TARGET_HEIGHT}:force_original_aspect_ratio=decrease`
      );
      videoFilters.push(
        `pad=${TARGET_WIDTH}:${TARGET_HEIGHT}:(ow-iw)/2:(oh-ih)/2`
      );
    } else {
      videoFilters.push(`scale=${TARGET_WIDTH}:${TARGET_HEIGHT}`);
    }
  }

  // ✅ Single input (TS with VIDEO only)
  const args = [
    "-use_wallclock_as_timestamps",
    "1",
    // Minimize demuxer startup on input switch
    "-probesize",
    "32",
    "-analyzeduration",
    "0",
    // Generate monotonically increasing PTS, ignore funky DTS, and keep latency low
    "-fflags",
    "+genpts+igndts+nobuffer",
    "-flags",
    "low_delay",
    "-rtbufsize",
    "0",
    "-max_interleave_delta",
    "0",
    "-i",
    // Keep UDP input buffer modest so switches re-lock quickly
    `udp://${FEED_HOST}:${FEED_V_PORT}?fifo_size=${Math.max(
      60000,
      FEED_FIFO_SIZE
    )}&overrun_nonfatal=1&reuse=1`,

    // // ---- Video out (H.264) ----
    // "-map",
    // "0:v:0",
    // "-c:v",
    // "libx264",
    // "-pix_fmt",
    // "yuv420p",
    // "-profile:v",
    // "main",
    // "-preset",
    // "fast",
    // "-tune",
    // "zerolatency",
    // "-g",
    // GOP,
    // // Allow immediate keyframe on switch/PLI; don't gate on GOP distance
    // "-keyint_min",
    // "1",
    // "-x264-params",
    // "open_gop=0:repeat-headers=1", // allow scenecut so reveal can trigger instant IDR
    // "-bf",
    // "0",
    // // Make RTP encoder emit an IDR whenever input has a keyframe (e.g., segment start)
    // "-force_key_frames",
    // "source",
    // "-b:v",
    // process.env.VBITRATE || "4000k",
    // "-maxrate",
    // process.env.VMAXRATE || process.env.VBITRATE || "4000k",
    // "-bufsize",
    // process.env.VBUFSIZE || "8000k",
    // "-f",
    // "rtp",
    // "-payload_type",
    // String(videoPt),
    // "-ssrc",
    // String(videoSsrc),
    // vOut,
    "-map",
    "0:v:0",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-profile:v",
    process.env.VPROFILE || "baseline",
    "-preset",
    process.env.VPRESET || "superfast",
    "-tune",
    "zerolatency",
    "-g",
    GOP,
    // Allow immediate keyframe on switch/PLI; don't gate on GOP distance
    "-keyint_min",
    "1",
    "-bf",
    "0",
    "-x264-params",
    "open_gop=0:repeat-headers=1",
    ...(videoFilters.length ? ["-vf", videoFilters.join(",")] : []),
    // Make RTP encoder emit an IDR whenever input has a keyframe (e.g., segment start)
    "-force_key_frames",
    "source",
    "-b:v",
    process.env.VBITRATE || "2000k",
    "-maxrate",
    process.env.VMAXRATE || process.env.VBITRATE || "2200k",
    "-bufsize",
    process.env.VBUFSIZE || "4000k",
    "-muxdelay",
    "0",
    "-muxpreload",
    "0",
    "-f",
    "rtp",
    "-payload_type",
    String(videoPt),
    "-ssrc",
    String(videoSsrc),
    vOut,
  ];

  console.log("[encoder] ffmpeg", args.join(" "));
  encoder = spawnFFmpeg(args, { label: "encoder" });
}

/**
 * Stop current feeder (if any).
 */
async function stopFeeder() {
  if (!feeder) return;
  const p = feeder;
  feeder = null;
  await new Promise((res) => {
    let done = false;
    const finish = () => {
      if (!done) {
        done = true;
        res();
      }
    };
    p.once("close", finish);
    try {
      p.kill("SIGTERM");
    } catch {}
    setTimeout(() => {
      try {
        p.kill("SIGKILL");
      } catch {}
    }, 400);
    setTimeout(finish, 1500);
  });
}

// Faster, non-blocking feeder shutdown for seamless handover.
// Sends SIGTERM and schedules a SIGKILL without awaiting process exit.
function stopFeederQuick() {
  if (!feeder) return;
  try {
    feeder.kill("SIGTERM");
  } catch {}
  const p = feeder;
  // fire-and-forget hard kill shortly after to ensure port is freed
  setTimeout(() => {
    try {
      p.kill("SIGKILL");
    } catch {}
  }, 300);
}

/**
 * Start a feeder that decodes a file and sends one MPEG-TS (VIDEO only) over UDP to FEED_V_PORT.
 * If loop=true, it loops; otherwise it plays once and exits.
 */
async function startFeeder({ input, loop = false }) {
  // Don't block on stopping prior feeder; overlap a tiny bit to avoid gaps.
  // This greatly reduces visible stalls at switch time.
  stopFeederQuick();

  const GOP = String(process.env.GOP || 30);

  const args = [
    "-re",
    ...(loop ? ["-stream_loop", "-1"] : []),
    "-i",
    input,

    "-use_wallclock_as_timestamps",
    "1",
    "-fflags",
    "+genpts+nobuffer",
    "-muxdelay",
    "0",
    "-muxpreload",
    "0",
    "-flush_packets",
    "1",
    "-mpegts_flags",
    "+resend_headers+initial_discontinuity",

    // Remux VIDEO only into a single TS socket (no re-encode for fast start)
    "-map",
    "0:v:0",
    "-c:v",
    "copy",
    "-bsf:v",
    "h264_mp4toannexb",
    "-an",

    "-f",
    "mpegts",
    `udp://${FEED_HOST}:${FEED_V_PORT}?pkt_size=1316`,
  ];

  console.log("[feeder] ffmpeg", args.join(" "));
  feeder = spawnFFmpeg(args, { label: "feeder" });
}

/**
 * Public API used by game loop.
 * Ensures encoder is persistent; swaps feeder source atomically.
 */
export function startHostLoop(inputPath) {
  // No lock needed beyond swap sequencing; (re)start feeder in loop mode
  return (switchLock = switchLock.then(() =>
    startFeeder({ input: inputPath, loop: true })
  ));
}

/**
 * Helper if you want to explicitly make sure host loop is up.
 */
export function resumeHostLoop() {
  return (switchLock = switchLock.then(async () => {
    await startFeeder({ input: defaultHost, loop: true });
  }));
}

export function playRevealOnce(inputPath, { onEnd } = {}) {
  return (switchLock = switchLock.then(async () => {
    // play reveal once
    await startFeeder({ input: inputPath, loop: false });

    // when feeder exits, signal end; the caller decides when to start host
    await new Promise((resolve) => {
      feeder?.once("close", async () => {
        try {
          onEnd?.();
        } catch {}
        resolve();
      });
    });
  }));
}

// Remember host path so we can resume after reveal
let defaultHost = "./assets/host.mp4";
export function setDefaultHost(path) {
  defaultHost = path;
}

/**
 * Initialize the persistent encoder (must be called after mediasoup transports exist).
 */
export function bindEncoderToTransports(opts) {
  startEncoder(opts);
}

// Play the host clip once (no loop). Useful to align reveal exactly at host end.
export function playHostOnce({
  onStart,
  onEnd,
  prerollMs = Number(process.env.HOST_PREROLL_MS || 250),
} = {}) {
  return (switchLock = switchLock.then(async () => {
    await startFeeder({ input: defaultHost, loop: false });
    // Signal start shortly after feeder begins to give the pipeline a breath
    if (typeof onStart === "function") {
      setTimeout(() => {
        try {
          onStart();
        } catch {}
      }, Math.max(0, prerollMs));
    }
    return new Promise((resolve) => {
      feeder?.once("close", () => {
        try {
          onEnd?.();
        } catch {}
        resolve();
      });
    });
  }));
}

// Graceful shutdown helpers to avoid orphaned ffmpeg holding UDP ports
async function stopEncoder() {
  if (!encoder) return;
  const p = encoder;
  encoder = null;
  await new Promise((res) => {
    let done = false;
    const finish = () => {
      if (!done) {
        done = true;
        res();
      }
    };
    p.once("close", finish);
    try {
      p.kill("SIGTERM");
    } catch {}
    setTimeout(() => {
      try {
        p.kill("SIGKILL");
      } catch {}
    }, 400);
    setTimeout(finish, 1500);
  });
}

export async function shutdownFFmpeg() {
  try {
    await stopFeeder();
  } catch {}
  try {
    await stopEncoder();
  } catch {}
}
