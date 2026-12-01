// src/server.js
import express from "express";
import cors from "cors";
import http from "http";
import compression from "compression";
import { Server as SocketIOServer } from "socket.io";
import dotenv from "dotenv";
dotenv.config();
import config from "./config.js";
import { createControlPlaneClient } from "./services/controlPlane.js";
import { createPlaySessionStore } from "./services/playSessionStore.js";
import { createExternalWalletClient } from "./services/externalWallet.js";
import { connectRedis, createRedisConnection, disconnectRedis } from "./services/redis.js";
import { createGameCommandClient } from "./services/commandBus.js";
import { createGameEventSubscriber } from "./services/eventBus.js";
import { PlaySession } from "./db/models/PlaySession.js";

// Which game is running: Runway | Indian Diva | Octagon
const CURRENT_GAME = process.env.CURRENT_GAME || "Runway";
process.env.CURRENT_GAME = CURRENT_GAME; // make available to other modules
console.log("Current game:", CURRENT_GAME);
export { CURRENT_GAME };

// DB + config
import { connectDB } from "./db/connection.js";
import { getActiveGameConfig } from "./db/models/GameConfig.js";
import { applyConfigOverrides } from "./config/constants.js";

// Stream
import {
  initBroadcaster,
  waitForStreamReady,
  shutdownMediasoup,
} from "./stream/mediasoup.js";
import { shutdownFFmpeg } from "./stream/ffmpeg.js";
import { registerStreamNamespace } from "./stream/socketHandlers.js";

const corsOptions = {
  origin: config.CORS_ORIGIN,
  methods: ["GET", "HEAD", "PUT", "PATCH", "POST", "DELETE", "OPTIONS"],
};

const app = express();
app.use(cors(corsOptions));
app.options("*", cors(corsOptions));
app.use(express.json());
// Enable gzip/deflate compression to reduce payload size
app.use(
  compression({
    threshold: 1024, // only compress responses > 1KB
    filter: (req, res) => {
      // Allow clients to opt-out per-request
      if (req.headers["x-no-compression"]) return false;
      return compression.filter(req, res);
    },
  })
);
console.log("Stream Bind IP:", process.env.STREAM_BIND_IP);
console.log("Stream Announced IP:", process.env.STREAM_ANNOUNCED_IP || "(unset)");
if (
  process.env.NODE_ENV === "production" &&
  !String(process.env.STREAM_ANNOUNCED_IP || "").trim()
) {
  console.warn(
    "[stream] STREAM_ANNOUNCED_IP is empty in production; WebRTC ICE will fail across NATs unless set to your public IPv4."
  );
}

// Load DB + apply config before importing game modules
try {
  await connectDB();
  const cfg = await getActiveGameConfig();
  applyConfigOverrides(cfg);
  console.log("[config] loaded from DB");
} catch (e) {
  console.warn("[config] using defaults; DB unavailable?", e?.message);
}

// Import modules that depend on config AFTER overrides are applied
const { registerRoutes } = await import("./http/routes.js");
const { registerSocketHandlers } = await import("./ws/socketHandlers.js");
const {
  attachIO,
  attachRuntime,
  stopRoundLoop,
  cleanupRoundTimers,
  applyRemoteGameEvent,
} = await import("./game/round.js");
const { disconnectDB } = await import("./db/connection.js");

const redis = createRedisConnection(config, "web");
const subscriberRedis = createRedisConnection(config, "web-events");
await Promise.all([connectRedis(redis), connectRedis(subscriberRedis)]);

const commandClient = createGameCommandClient({ redis, config });
const eventSubscriber = createGameEventSubscriber({
  redis: subscriberRedis,
  config,
});

const playSessionStore = createPlaySessionStore({ PlaySession });
const controlPlaneClient = createControlPlaneClient(config);
const externalWallet = createExternalWalletClient({ config, redis });

attachRuntime({
  config,
  currentGame: CURRENT_GAME,
  playSessionStore,
  controlPlaneClient,
  externalWallet,
  redis,
});

// HTTP routes
registerRoutes(app, {
  config,
  currentGame: CURRENT_GAME,
  playSessionStore,
  controlPlaneClient,
  externalWallet,
});

app.get("/health", (_req, res) => {
  res.json({
    ok: true,
    role: "web",
    redisReady: redis.isOpen,
    game: CURRENT_GAME,
  });
});

// HTTP -> WS server
const server = http.createServer(app);
const io = new SocketIOServer(server, {
  cors: {
    origin: config.CORS_ORIGIN,
    methods: ["GET", "POST"],
  },
});

// Attach io where game loop & round manager can emit
attachIO(io);

// Game sockets
registerSocketHandlers(io, { playSessionStore, commandClient });

// ✅ Init broadcaster and its Socket.IO namespace
await initBroadcaster(); // mediasoup + FFmpeg ingest
registerStreamNamespace(io); // mounts at /stream
await eventSubscriber.subscribe(applyRemoteGameEvent);

commandClient
  .execute("get_round", {}, { dedupeKey: `boot-round:${Date.now()}` })
  .then((res) => {
    if (res?.round?.phase === "OPEN") {
      return applyRemoteGameEvent({ event: "round_state", payload: res.round });
    }
  })
  .catch(() => {});

// Boot
const PORT = config.PORT || 8000;
const serverInst = server.listen(PORT, () => {
  console.log(`Server on http://localhost:${PORT}`);
  console.log("Streaming namespace at /stream");
  (async () => {
    try {
      await waitForStreamReady({ timeoutMs: 5000 });
    } catch (e) {
      console.warn("[stream] ready wait timeout; continuing", e?.message);
    }
  })();
});

export default serverInst;

// Ensure child ffmpeg processes are cleaned up on shutdown to free UDP ports
const cleanup = async () => {
  try {
    // Stop game timers/intervals
    try {
      cleanupRoundTimers();
    } catch {}
    try {
      stopRoundLoop();
    } catch {}
    // Close Socket.IO and HTTP server to release sockets
    try {
      await new Promise((r) => io.close(() => r()));
    } catch {}
    try {
      await new Promise((r) => server.close(() => r()));
    } catch {}
    // Tear down mediasoup transports/worker
    try {
      await shutdownMediasoup();
    } catch {}
    await shutdownFFmpeg();
  } catch {}
  try {
    await Promise.all([
      disconnectRedis(subscriberRedis).catch(() => {}),
      disconnectRedis(redis).catch(() => {}),
    ]);
  } catch {}
  try {
    await disconnectDB();
  } catch {}
};
process.on("SIGINT", async () => {
  await cleanup();
  process.exit(0);
});
process.on("SIGTERM", async () => {
  await cleanup();
  process.exit(0);
});
process.on("uncaughtException", async (err) => {
  console.error("uncaughtException", err);
  await cleanup();
  process.exit(1);
});
process.on("unhandledRejection", async (err) => {
  console.error("unhandledRejection", err);
  await cleanup();
  process.exit(1);
});
