import "dotenv/config";
import http from "node:http";
import crypto from "node:crypto";

import config from "./config.js";
import { connectDB, disconnectDB } from "./db/connection.js";
import { getActiveGameConfig } from "./db/models/GameConfig.js";
import { applyConfigOverrides } from "./config/constants.js";
import { PlaySession } from "./db/models/PlaySession.js";
import { createControlPlaneClient } from "./services/controlPlane.js";
import { createExternalWalletClient } from "./services/externalWallet.js";
import { createPlaySessionStore } from "./services/playSessionStore.js";
import {
  connectRedis,
  createRedisConnection,
  disconnectRedis,
} from "./services/redis.js";
import { createGameCommandWorker } from "./services/commandBus.js";
import { createGameEventPublisher } from "./services/eventBus.js";
import { createWorkerLock } from "./services/workerLock.js";
import {
  addBets,
  attachRuntime,
  getCurrentRound,
  newRound,
  refundPendingBets,
  startRoundLoop,
  stopRoundLoop,
  cleanupRoundTimers,
} from "./game/round.js";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const CURRENT_GAME = process.env.CURRENT_GAME || "Runway";
process.env.CURRENT_GAME = CURRENT_GAME;

const workerState = {
  hasLeadership: false,
  redisReady: false,
  activeRoundId: null,
};

const createHealthServer = () =>
  http.createServer((_req, res) => {
    const ok = workerState.redisReady && workerState.hasLeadership;
    res.writeHead(ok ? 200 : 503, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        ok,
        role: "game-worker",
        game: CURRENT_GAME,
        hasLeadership: workerState.hasLeadership,
        redisReady: workerState.redisReady,
        activeRoundId: workerState.activeRoundId,
      })
    );
  });

const handleCommand = async (command) => {
  switch (command.type) {
    case "place_bets":
      return addBets(
        command.payload?.roundId,
        command.payload?.socketId || command.id,
        command.payload?.bets,
        {
          COLORSParam: command.payload?.colors,
          playSession: command.payload?.playSession,
        }
      );
    case "get_round":
      return { ok: true, round: getCurrentRound() };
    default:
      return { ok: false, error: `Unsupported command type: ${command.type}` };
  }
};

const boot = async () => {
  await connectDB();
  try {
    const cfg = await getActiveGameConfig();
    applyConfigOverrides(cfg);
    console.log("[config] loaded from DB");
  } catch (error) {
    console.warn("[config] using defaults; DB unavailable?", error?.message);
  }

  const redis = createRedisConnection(config, "worker");
  const blockingRedis = createRedisConnection(config, "worker-blocking");
  await Promise.all([connectRedis(redis), connectRedis(blockingRedis)]);
  workerState.redisReady = true;

  const workerId = config.WORKER_ID || crypto.randomUUID();
  const lock = createWorkerLock({ redis, config, workerId });
  const commandWorker = createGameCommandWorker({ redis, blockingRedis, config });
  const eventPublisher = createGameEventPublisher({ redis, config });
  const playSessionStore = createPlaySessionStore({ PlaySession });
  const controlPlaneClient = createControlPlaneClient(config);
  const externalWallet = createExternalWalletClient({ config, redis });

  attachRuntime({
    config,
    currentGame: CURRENT_GAME,
    playSessionStore,
    controlPlaneClient,
    externalWallet,
    eventPublisher,
    redis,
  });

  const healthServer = createHealthServer();
  healthServer.listen(config.WORKER_HEALTH_PORT, () => {
    console.log(`Game worker health listening on port ${config.WORKER_HEALTH_PORT}`);
  });

  let renewalTimer = null;
  const startRenewal = () => {
    renewalTimer = setInterval(async () => {
      try {
        const renewed = await lock.renew();
        if (!renewed) {
          workerState.hasLeadership = false;
          console.error("Game worker lost leadership lock.");
          process.exit(1);
        }
      } catch (error) {
        workerState.hasLeadership = false;
        console.error("Game worker failed to renew lock.", error);
        process.exit(1);
      }
    }, Math.max(1000, Number(config.WORKER_LOCK_RENEW_MS || 5000)));
  };

  const stopRenewal = () => {
    if (renewalTimer) {
      clearInterval(renewalTimer);
      renewalTimer = null;
    }
  };

  const shutdown = async (code = 0) => {
    workerState.hasLeadership = false;
    stopRenewal();
    cleanupRoundTimers();
    stopRoundLoop();
    await refundPendingBets("worker_shutdown").catch(() => {});
    await lock.release().catch(() => {});
    healthServer.close(() => {});
    await Promise.all([
      disconnectRedis(blockingRedis).catch(() => {}),
      disconnectRedis(redis).catch(() => {}),
    ]);
    await disconnectDB().catch(() => {});
    process.exit(code);
  };

  process.on("SIGINT", () => shutdown(0));
  process.on("SIGTERM", () => shutdown(0));

  while (true) {
    const acquired = await lock.acquire();
    if (acquired) break;
    console.log("Game worker waiting for leadership...");
    await sleep(Math.max(1000, Number(config.WORKER_LOCK_RETRY_MS || 3000)));
  }

  workerState.hasLeadership = true;
  startRenewal();
  await newRound();
  startRoundLoop();
  workerState.activeRoundId = getCurrentRound()?.id || null;
  console.log(`Game worker started as leader ${workerId}`);

  while (workerState.hasLeadership) {
    const command = await commandWorker.dequeue(1);
    if (!command) {
      workerState.activeRoundId = getCurrentRound()?.id || null;
      continue;
    }

    try {
      const deduped = await commandWorker.getDedupedResult(command);
      if (deduped) {
        await commandWorker.respond(command, deduped);
        continue;
      }

      const result = await handleCommand(command);
      workerState.activeRoundId = getCurrentRound()?.id || null;
      await commandWorker.respond(command, result);
    } catch (error) {
      console.error("Game worker command failed:", error);
      await commandWorker.respond(command, {
        ok: false,
        error: error?.message || "Game worker failed to process command.",
      });
    }
  }
};

boot().catch((error) => {
  console.error("Game worker startup failed:", error);
  process.exit(1);
});
