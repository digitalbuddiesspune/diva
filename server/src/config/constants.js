// src/config/constants.js
import crypto from "crypto";
import { spawnSync } from "child_process";

// This module exposes live bindings that can be overridden at runtime
// by calling applyConfigOverrides(). This lets us load config from DB
// before other modules import these values.

// -------- Defaults --------
const DEFAULTS = {
  colors: ["red", "yellow", "blue", "green", "white", "black"],
  baseColors: ["red", "yellow", "blue"],
  derivedColors: ["green", "black", "white"],
  targetRTP: 0.97,
  currency: { code: "INR", symbol: "₹", name: "Indian Rupee" },
  rigThresholdInr: 100_000,
  roundDurationMs: 22_000,
  revealDurationMs: 13_000,
  switchEarlyMs: Number(process.env.SWITCH_EARLY_MS || 1500),
};

console.log("Switch early ms:", DEFAULTS.switchEarlyMs);

// Try to auto-detect host clip duration (ms) via ffprobe; fall back to env or default
function probeDurationMs(path) {
  try {
    const res = spawnSync(
      "ffprobe",
      [
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=nw=1:nk=1",
        path,
      ],
      { encoding: "utf8" }
    );
    if (res.status === 0) {
      const sec = parseFloat(String(res.stdout).trim());
      if (isFinite(sec) && sec > 0) return Math.round(sec * 1000);
    }
  } catch {}
  return null;
}

const HOST_PATH = process.env.INPUT_HOST || "./assets/host.mp4";
const PROBED_HOST_MS = probeDurationMs(HOST_PATH);
const ENV_HOST_MS = Number(process.env.VIDEO_DURATION_MS || 0);
const DEFAULT_VIDEO_MS =
  (Number.isFinite(ENV_HOST_MS) && ENV_HOST_MS > 0
    ? ENV_HOST_MS
    : PROBED_HOST_MS) || 25_000;

// -------- Live bindings (exported) --------
export let COLORS = [...DEFAULTS.colors];
export let BASE = new Set(DEFAULTS.baseColors);
export let DERIVED = new Set(DEFAULTS.derivedColors);

export let N = COLORS.length;
export let P = 1 / N; // single color on a position
export let P_SAME = N * P * P; // same color on both = 1/6
export let P_DIFF = 1 - P_SAME; // different = 5/6
export let P_GROUP = 3 / 6; // base/derived on a given position = 1/2
export let P_NUMBER = 1 / 36; // exact number among 36 pairs
export let P_HALF = 1 / 2; // big/small or odd/even

export let TARGET_RTP = DEFAULTS.targetRTP;
export let CURRENCY = { ...DEFAULTS.currency };
export let RIG_THRESHOLD_INR = DEFAULTS.rigThresholdInr;

export let VIDEO_DURATION_MS = DEFAULT_VIDEO_MS;
export const VIDEO_START_EPOCH = Date.now(); // anchor point
export let REVEAL_DURATION_MS = DEFAULTS.revealDurationMs;
export let ROUND_DURATION_MS = DEFAULTS.roundDurationMs;
export let SWITCH_EARLY_MS = DEFAULTS.switchEarlyMs;

export let PAIRS = [];

function recomputeDerived() {
  N = COLORS.length;
  P = 1 / N;
  P_SAME = N * P * P;
  P_DIFF = 1 - P_SAME;
  P_GROUP = 3 / 6;
  P_NUMBER = 1 / 36;
  P_HALF = 1 / 2;

  PAIRS = [];
  for (let i = 0; i < COLORS.length; i++) {
    for (let j = 0; j < COLORS.length; j++) {
      PAIRS.push({ top: COLORS[i], bottom: COLORS[j] });
    }
  }
  // Recompute payouts too
  PAYOUTS = {
    pairSpecific: TARGET_RTP / (P * P),
    topColor: TARGET_RTP / P,
    bottomColor: TARGET_RTP / P,
    sameAny: TARGET_RTP / P_SAME,
    different: TARGET_RTP / P_DIFF,
    topGroup: TARGET_RTP / P_GROUP,
    bottomGroup: TARGET_RTP / P_GROUP,
    numberExact: TARGET_RTP / P_NUMBER,
    halfEvenOdd: TARGET_RTP / P_HALF,
  };
}

// Allow runtime overrides (e.g., from MongoDB GameConfig)
export function applyConfigOverrides(cfg = {}) {
  try {
    if (Array.isArray(cfg.colors) && cfg.colors.length > 0) {
      COLORS = [...cfg.colors];
    }
    if (Array.isArray(cfg.baseColors) && cfg.baseColors.length > 0) {
      BASE = new Set(cfg.baseColors);
    }
    if (Array.isArray(cfg.derivedColors) && cfg.derivedColors.length > 0) {
      DERIVED = new Set(cfg.derivedColors);
    }
    if (Number.isFinite(cfg.targetRTP) && cfg.targetRTP > 0) {
      TARGET_RTP = cfg.targetRTP;
    }
    if (cfg.currency && typeof cfg.currency === "object") {
      CURRENCY = { ...CURRENCY, ...cfg.currency };
    }
    if (Number.isFinite(cfg.rigThresholdInr) && cfg.rigThresholdInr > 0) {
      RIG_THRESHOLD_INR = cfg.rigThresholdInr;
    }
    if (Number.isFinite(cfg.roundDurationMs) && cfg.roundDurationMs > 0) {
      ROUND_DURATION_MS = cfg.roundDurationMs;
    }
    if (Number.isFinite(cfg.revealDurationMs) && cfg.revealDurationMs > 0) {
      REVEAL_DURATION_MS = cfg.revealDurationMs;
    }
    if (Number.isFinite(cfg.switchEarlyMs) && cfg.switchEarlyMs >= 0) {
      SWITCH_EARLY_MS = cfg.switchEarlyMs;
    }
    if (Number.isFinite(cfg.videoDurationMs) && cfg.videoDurationMs > 0) {
      VIDEO_DURATION_MS = cfg.videoDurationMs;
    }

    recomputeDerived();

    // Optional: payout overrides
    if (cfg.payoutOverrides && typeof cfg.payoutOverrides === "object") {
      PAYOUTS = { ...PAYOUTS, ...cfg.payoutOverrides };
    }
  } catch (e) {
    console.warn("[config] failed applying overrides", e.message);
  }
}

// Helpers to go between pair <-> number 1..36
export function pairToNumber(top, bottom) {
  const i = COLORS.indexOf(top);
  const j = COLORS.indexOf(bottom);
  if (i < 0 || j < 0) return null;
  return i * N + j + 1; // 1..36
}
export function numberToPair(n) {
  const idx = Number(n) - 1;
  if (idx < 0 || idx >= 36) return null;
  const i = Math.floor(idx / N);
  const j = idx % N;
  return { top: COLORS[i], bottom: COLORS[j] };
}

export const isBase = (c) => BASE.has(c);
export const isDerived = (c) => DERIVED.has(c);

// RNG
export function drawColor() {
  const idx = crypto.randomInt(COLORS.length);
  return COLORS[idx];
}

// Payouts (live binding; derived from TARGET_RTP & probabilities)
export let PAYOUTS = {
  pairSpecific: TARGET_RTP / (P * P),
  topColor: TARGET_RTP / P,
  bottomColor: TARGET_RTP / P,
  sameAny: TARGET_RTP / P_SAME,
  different: TARGET_RTP / P_DIFF,
  topGroup: TARGET_RTP / P_GROUP,
  bottomGroup: TARGET_RTP / P_GROUP,
  numberExact: TARGET_RTP / P_NUMBER,
  halfEvenOdd: TARGET_RTP / P_HALF,
};

export function theoreticalRTP() {
  return {
    pairSpecific: P * P * PAYOUTS.pairSpecific,
    topColor: P * PAYOUTS.topColor,
    bottomColor: P * PAYOUTS.bottomColor,
    sameAny: P_SAME * PAYOUTS.sameAny,
    different: P_DIFF * PAYOUTS.different,
    topGroup: P_GROUP * PAYOUTS.topGroup,
    bottomGroup: P_GROUP * PAYOUTS.bottomGroup,
    numberExact: P_NUMBER * PAYOUTS.numberExact,
    bigSmall: P_HALF * PAYOUTS.halfEvenOdd,
    oddEven: P_HALF * PAYOUTS.halfEvenOdd,
  };
}

