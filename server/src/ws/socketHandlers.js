// src/ws/socketHandlers.js
import { COLORS } from "../config/constants.js";
import { videoMeta, getCurrentRound } from "../game/round.js";
import { history, stats } from "../game/stats.js";

const resolvePlayToken = (socket) =>
  String(
    socket.handshake?.auth?.playToken ||
      socket.handshake?.query?.playToken ||
      ""
  ).trim();

export function registerSocketHandlers(io, { playSessionStore, commandClient }) {
  io.on("connection", async (socket) => {
    const playToken = resolvePlayToken(socket);
    const playSession = await playSessionStore.getByPlayToken(playToken);
    if (!playSession) {
      socket.emit("session_error", { error: "Invalid play session." });
      socket.disconnect(true);
      return;
    }

    socket.data.playToken = playSession.playToken;
    socket.data.playSession = playSession;
    socket.join(`play:${playSession.playToken}`);

    // Initial video sync
    socket.emit("video_sync", {
      startEpoch: videoMeta.VIDEO_START_EPOCH,
      serverTime: Date.now(),
      duration: videoMeta.VIDEO_DURATION_MS,
    });

    console.log("Client connected:", socket.id);

    let round = getCurrentRound();
    if (!round) {
      const roundResult = await commandClient.execute("get_round", {}, {
        dedupeKey: `get-round:${socket.id}`,
      });
      round = roundResult?.round || null;
    }
    if (round) {
      // Always send the round state first
      socket.emit("round_state", {
        id: round.id,
        phase: round.phase,
        startAt: round.startAt,
        lockAt: round.lockAt,
        serverTime: Date.now(),
      });

      // If we are in reveal phase and video hasn't finished yet, sync the client
      if (round.phase === "SETTLED" && round.revealStartAt) {
        const elapsed = Date.now() - round.revealStartAt;
        if (elapsed < round.revealDuration) {
          socket.emit("reveal_start", {
            roundId: round.id,
            outcome: round.outcome,
            serverTime: round.revealStartAt,
            duration: round.revealDuration,
          });
        }
      }
    }

    socket.emit("stats_update", { history, stats });

    socket.on("place_bets", async (payload, ack) => {
      try {
        const { roundId, bets } = payload || {};
        const result = await commandClient.execute(
          "place_bets",
          {
            roundId,
            socketId: socket.id,
            bets,
            playSession,
            colors: COLORS,
          },
          {
            dedupeKey:
              payload?.dedupeKey ||
              `${playSession.playToken}:${roundId}:${Date.now()}:${Math.random()}`,
          }
        );
        return ack?.(result);
      } catch (err) {
        console.error("place_bets handler error:", err);
        return ack?.({
          ok: false,
          error: err.message || "Internal server error",
        });
      }
    });
  });
}
