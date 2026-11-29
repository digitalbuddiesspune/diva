import dotenv from "dotenv";

dotenv.config();

const parseNumber = (value, fallback) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const parseBoolean = (value, fallback = false) => {
  if (value === undefined || value === null) {
    return fallback;
  }
  const normalized = String(value).trim().toLowerCase();
  if (["true", "1", "yes", "y"].includes(normalized)) {
    return true;
  }
  if (["false", "0", "no", "n"].includes(normalized)) {
    return false;
  }
  return fallback;
};

const parseCorsOrigin = (value) => {
  if (!value) return "*";
  const trimmed = String(value).trim();
  if (!trimmed || trimmed === "*") return "*";
  const list = trimmed
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  return list.length <= 1 ? list[0] || "*" : list;
};

const config = {
  PORT: parseNumber(process.env.PORT, 8000),
  CORS_ORIGIN: parseCorsOrigin(process.env.CORS_ORIGIN),
  WORKER_HEALTH_PORT: parseNumber(process.env.WORKER_HEALTH_PORT, 4100),
  MONGODB_URI: process.env.MONGODB_URI || "",
  DEFAULT_CURRENCY: process.env.DEFAULT_CURRENCY || "INR",
  GAME_SERVER_ID: process.env.GAME_SERVER_ID || "color-rtp-local",
  REDIS_URL: process.env.REDIS_URL || "redis://127.0.0.1:6379",
  REDIS_KEY_PREFIX:
    process.env.REDIS_KEY_PREFIX ||
    String(process.env.CURRENT_GAME || "color-rtp")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, ""),
  REDIS_COMMAND_QUEUE_KEY:
    process.env.REDIS_COMMAND_QUEUE_KEY ||
    `${String(process.env.REDIS_KEY_PREFIX || process.env.CURRENT_GAME || "color-rtp")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")}:commands`,
  REDIS_WORKER_LOCK_KEY:
    process.env.REDIS_WORKER_LOCK_KEY ||
    `${String(process.env.REDIS_KEY_PREFIX || process.env.CURRENT_GAME || "color-rtp")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")}:worker:leader`,
  COMMAND_TIMEOUT_MS: parseNumber(process.env.COMMAND_TIMEOUT_MS, 30000),
  COMMAND_RESPONSE_TTL_SECONDS: parseNumber(
    process.env.COMMAND_RESPONSE_TTL_SECONDS,
    60
  ),
  WORKER_LOCK_TTL_MS: parseNumber(process.env.WORKER_LOCK_TTL_MS, 15000),
  WORKER_LOCK_RENEW_MS: parseNumber(process.env.WORKER_LOCK_RENEW_MS, 5000),
  WORKER_LOCK_RETRY_MS: parseNumber(process.env.WORKER_LOCK_RETRY_MS, 3000),
  WORKER_ID: process.env.WORKER_ID || "",
  CONTROL_PLANE_BASE_URL: process.env.CONTROL_PLANE_BASE_URL || "",
  CONTROL_PLANE_GAME_SERVER_KEY:
    process.env.CONTROL_PLANE_GAME_SERVER_KEY || "",
  CONTROL_PLANE_GAME_SERVER_SECRET:
    process.env.CONTROL_PLANE_GAME_SERVER_SECRET || "",
  CONTROL_PLANE_TIMEOUT_MS: parseNumber(
    process.env.CONTROL_PLANE_TIMEOUT_MS,
    8000
  ),
  CONTROL_PLANE_ENABLED: parseBoolean(
    process.env.CONTROL_PLANE_ENABLED,
    false
  ),
  OPERATIONS_BASE_URL:
    process.env.OPERATIONS_BASE_URL || "https://operations.dpbossking.com",
  OPERATIONS_INTERNAL_KEY: String(
    process.env.OPERATIONS_INTERNAL_KEY || ""
  ).trim(),
  OPERATIONS_TIMEOUT_MS: parseNumber(process.env.OPERATIONS_TIMEOUT_MS, 8000),
  OPERATIONS_RETRY_ATTEMPTS: Math.max(
    1,
    parseNumber(process.env.OPERATIONS_RETRY_ATTEMPTS, 3)
  ),
  OPERATIONS_DEFAULT_GID: parseNumber(process.env.OPERATIONS_DEFAULT_GID, 0),
  ALLOW_LOCAL_DEV_SESSION: parseBoolean(
    process.env.ALLOW_LOCAL_DEV_SESSION,
    false
  ),
  DUMMY_WALLET_START: parseNumber(process.env.DUMMY_WALLET_START, 5000),
};

export default config;
