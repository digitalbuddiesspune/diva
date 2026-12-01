// src/game/round.js
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { v4 as uuidv4 } from "uuid";
import {
  COLORS,
  PAIRS,
  drawColor,
  pairToNumber,
  PAYOUTS,
  REVEAL_DURATION_MS,
  ROUND_DURATION_MS,
  VIDEO_DURATION_MS,
  VIDEO_START_EPOCH,
  RIG_THRESHOLD_INR,
  SWITCH_EARLY_MS,
} from "../config/constants.js";
import { resolveBet } from "./resolveBet.js";
import { Round } from "../db/models/Round.js";
import { Bet } from "../db/models/Bet.js";
import { isDBConnected } from "../db/connection.js";
import { WalletHistory } from "../db/models/WalletHistory.js";
import { getBalance, setBalance } from "./wallet.js";
import { history, stats, updateStats } from "./stats.js";
import { playVideo } from "../stream/mediasoup.js";
import { playHostOnce } from "../stream/ffmpeg.js";

export const PHASE = { OPEN: "OPEN", LOCKED: "LOCKED", SETTLED: "SETTLED" };

let ioRef = null;
let currentRound = null;
let pendingBets = new Map();
let lockTimer = null;
let revealTimer = null;
let nextRoundTimer = null;
let loopInterval = null;
let mirrorRevealPromise = Promise.resolve();
let mirroredHostRoundId = null;
const resultDurationCache = new Map();

let runtime = {
  config: null,
  currentGame: process.env.CURRENT_GAME || "Runway",
  playSessionStore: null,
  controlPlaneClient: null,
  externalWallet: null,
  eventPublisher: null,
  redis: null,
};

const inFlightRoundTransactions = new Set();
const sentRoundTransactions = new Set();
const MAX_SENT_TX_CACHE = 5000;

const rememberSentTransaction = (key) => {
  if (sentRoundTransactions.size >= MAX_SENT_TX_CACHE) {
    const oldest = sentRoundTransactions.values().next().value;
    if (oldest) sentRoundTransactions.delete(oldest);
  }
  sentRoundTransactions.add(key);
};

const shortPlayerHash = (playerKey) =>
  crypto
    .createHash("sha256")
    .update(String(playerKey || "player"))
    .digest("hex")
    .slice(0, 12);

const buildAggregatedTransactionId = (kind, roundId, playerKey) =>
  `${kind}-${String(roundId || "").trim()}-${shortPlayerHash(playerKey)}`;

const acquireTransactionSlot = async (kind, roundId, playerKey) => {
  const txKey = `${kind}:${roundId}:${playerKey}`;
  if (inFlightRoundTransactions.has(txKey)) {
    return { acquired: false, reason: "in_flight", txKey };
  }
  if (sentRoundTransactions.has(txKey)) {
    return { acquired: false, reason: "already_sent", txKey };
  }

  const redis = runtime.redis;
  const prefix = runtime.config?.REDIS_KEY_PREFIX || "color-rtp";
  const redisKey = `${prefix}:tx-guard:${txKey}`;
  let acquiredRedis = false;

  if (redis?.isOpen) {
    const ok = await redis.set(redisKey, "1", { NX: true, EX: 86400 });
    if (!ok) {
      rememberSentTransaction(txKey);
      return { acquired: false, reason: "already_sent", txKey };
    }
    acquiredRedis = true;
  }

  inFlightRoundTransactions.add(txKey);

  return {
    acquired: true,
    txKey,
    async release(committed) {
      inFlightRoundTransactions.delete(txKey);
      if (committed) {
        rememberSentTransaction(txKey);
      } else if (acquiredRedis && redis?.isOpen) {
        await redis.del(redisKey).catch(() => {});
      }
    },
  };
};

export function attachIO(io) {
  ioRef = io;
}

export function attachRuntime(nextRuntime) {
  runtime = { ...runtime, ...(nextRuntime || {}) };
}

const getCurrentGameName = () =>
  runtime.currentGame || process.env.CURRENT_GAME || "Runway";
const getWalletClient = () => runtime.externalWallet;
const getControlPlaneClient = () => runtime.controlPlaneClient;
const getDefaultCurrency = () => runtime.config?.DEFAULT_CURRENCY || "INR";
const buildPlayerRoom = (playToken) => `play:${playToken}`;
const buildSettlementCreditTransactionId = (transactionId) =>
  `${String(transactionId || "").trim()}:credit`;

const publishEvent = async (event, payload, options = {}) => {
  if (runtime.eventPublisher) {
    await runtime.eventPublisher.publish(event, payload, options).catch((error) => {
      console.error("[round] publish failed", event, error);
    });
  }
};

const emitLocal = (event, payload, { room = null } = {}) => {
  if (!ioRef) return;
  if (room) ioRef.to(room).emit(event, payload);
  else ioRef.emit(event, payload);
};

const emitAuthoritative = async (event, payload, options = {}) => {
  emitLocal(event, payload, options);
  await publishEvent(event, payload, options);
};

const publicRoundState = (round = currentRound) =>
  round
    ? {
        id: round.id,
        phase: round.phase,
        startAt: round.startAt,
        lockAt: round.lockAt,
        serverTime: Date.now(),
      }
    : null;

const clearRoundTimers = () => {
  for (const timer of [lockTimer, revealTimer, nextRoundTimer]) {
    if (timer) {
      try {
        clearTimeout(timer);
      } catch {}
    }
  }
  lockTimer = null;
  revealTimer = null;
  nextRoundTimer = null;
};

const computeOutcome = () => {
  const allBets = Array.from(pendingBets.values()).flat();
  const hasHighStake = allBets.some(
    (bet) => Number(bet.stake) >= RIG_THRESHOLD_INR
  );

  if (!hasHighStake) {
    const top = drawColor();
    const bottom = drawColor();
    return { top, bottom, number: pairToNumber(top, bottom) };
  }

  let best = null;
  for (const pair of PAIRS) {
    const sum = allBets.reduce(
      (acc, bet) => acc + resolveBet(bet, pair.top, pair.bottom).payout,
      0
    );
    if (!best || sum < best.sum) {
      best = {
        sum,
        top: pair.top,
        bottom: pair.bottom,
        number: pairToNumber(pair.top, pair.bottom),
      };
    }
  }
  return { top: best.top, bottom: best.bottom, number: best.number };
};

const buildResultVideoPath = (top, bottom) =>
  `./assets/results/${bottom}/${top}+${bottom}.mp4`;

const getResultVideoDurationMs = (top, bottom) => {
  const path = buildResultVideoPath(top, bottom);
  if (resultDurationCache.has(path)) {
    return resultDurationCache.get(path);
  }

  let durationMs = REVEAL_DURATION_MS;
  try {
    const result = spawnSync(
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
    const seconds = Number.parseFloat(String(result.stdout || "").trim());
    if (result.status === 0 && Number.isFinite(seconds) && seconds > 0) {
      durationMs = Math.round(seconds * 1000);
    }
  } catch {}

  resultDurationCache.set(path, durationMs);
  return durationMs;
};

const persistRoundStart = async () => {
  try {
    if (!isDBConnected()) return;
    await Round.create({
      game: getCurrentGameName(),
      roundId: currentRound.id,
      phase: currentRound.phase,
      startAt: currentRound.startAt,
      lockAt: currentRound.lockAt,
    });
  } catch (error) {
    if (error?.code !== 11000) {
      console.error("[round] persist start failed", error?.message || error);
    }
  }
};

const pushRevenueEvent = async (payload) => {
  const controlPlaneClient = getControlPlaneClient();
  if (!controlPlaneClient?.enabled) {
    return { ok: false, skipped: true, error: "Control plane integration disabled." };
  }
  if (!payload?.integrationId) {
    return { ok: false, skipped: true, error: "Missing integrationId." };
  }
  const normalized = {
    ...payload,
    sourceGameServerId:
      payload.sourceGameServerId ||
      runtime.config?.GAME_SERVER_ID ||
      "color-rtp-local",
    occurredAt: payload.occurredAt || new Date().toISOString(),
    currency: String(payload.currency || getDefaultCurrency()).trim().toUpperCase(),
  };
  const result = await controlPlaneClient.pushRevenueEvent(normalized);
  if (!result.ok) {
    console.error("[revenue] push failed", normalized.eventType, result.error);
  }
  return result;
};

export async function newRound() {
  clearRoundTimers();
  currentRound = {
    id: uuidv4(),
    startAt: Date.now(),
    lockAt: Date.now() + ROUND_DURATION_MS,
    phase: PHASE.OPEN,
  };
  pendingBets = new Map();

  await persistRoundStart();
  await emitAuthoritative("round_state", publicRoundState());

  lockTimer = setTimeout(() => {
    lockRound().catch((error) =>
      console.error("[round] lock failed", error?.message || error)
    );
  }, Math.max(0, currentRound.lockAt - Date.now()));

  const revealAt =
    currentRound.startAt + VIDEO_DURATION_MS - Math.max(0, SWITCH_EARLY_MS);
  revealTimer = setTimeout(() => {
    revealRound().catch((error) =>
      console.error("[round] reveal failed", error?.message || error)
    );
  }, Math.max(0, revealAt - Date.now()));

  return currentRound;
}

export async function lockRound() {
  if (!currentRound || currentRound.phase !== PHASE.OPEN) return;
  currentRound.phase = PHASE.LOCKED;
  await emitAuthoritative("round_state", publicRoundState());
}

export async function refundPendingBets(reason = "round_aborted") {
  if (!currentRound || currentRound.phase === PHASE.SETTLED || pendingBets.size === 0) {
    return { refundedCount: 0 };
  }
  const walletClient = getWalletClient();
  const roundId = currentRound.id;
  const entries = Array.from(pendingBets.entries());
  pendingBets = new Map();
  let refundedCount = 0;

  for (const [playToken, bets] of entries) {
    if (!Array.isArray(bets) || bets.length === 0) continue;
    const playerKey = bets[0]?.externalUserId || playToken;
    const walletAdapter = bets[0]?.walletAdapter || null;
    const totalStake = +bets
      .reduce((sum, bet) => sum + Number(bet.stake || 0), 0)
      .toFixed(2);
    let latestBalance = null;

    if (totalStake > 0 && walletClient?.isEnabled(walletAdapter)) {
      const refundTranId = buildAggregatedTransactionId("ref", roundId, playerKey);
      const slot = await acquireTransactionSlot("refund", roundId, playerKey);
      if (slot.acquired) {
        let committed = false;
        try {
          const res = await walletClient.refund(
            {
              userId: playerKey,
              transactionId: refundTranId,
              amount: totalStake,
              roundId,
            },
            walletAdapter
          );
          if (res?.ok) {
            committed = true;
            refundedCount += 1;
            if (typeof res.balance === "number") {
              latestBalance = res.balance;
              setBalance(playerKey, res.balance);
            }
          } else {
            console.error("[round] refund failed", refundTranId, res?.error);
          }
        } catch (err) {
          console.error("[round] refund error", refundTranId, err?.message || err);
        } finally {
          await slot.release(committed);
        }
      }
    }

    await emitAuthoritative(
      "round_refunded",
      {
        roundId,
        reason,
        ...(typeof latestBalance === "number" ? { balance: latestBalance } : {}),
      },
      { room: buildPlayerRoom(playToken) }
    );
  }

  return { refundedCount };
}

async function revealRound() {
  if (!currentRound || currentRound.phase === PHASE.SETTLED) return;
  if (currentRound.phase === PHASE.OPEN) {
    await lockRound();
  }

  try {
    const { top, bottom, number } = computeOutcome();
    const revealDurationMs = getResultVideoDurationMs(top, bottom);
    currentRound.phase = PHASE.SETTLED;
    currentRound.revealStartAt = Date.now();
    currentRound.revealDuration = revealDurationMs;
    currentRound.outcome = { top, bottom, number };

    await emitAuthoritative("reveal_start", {
      roundId: currentRound.id,
      outcome: currentRound.outcome,
      serverTime: currentRound.revealStartAt,
      duration: revealDurationMs,
    });

    settleRoundWithOutcome(top, bottom, number).catch((error) =>
      console.error("[round] settlement failed", error?.message || error)
    );

    nextRoundTimer = setTimeout(() => {
      newRound().catch((error) =>
        console.error("[round] next round failed", error?.message || error)
      );
    }, revealDurationMs);
  } catch (error) {
    console.error("[round] reveal aborted, refunding pending bets:", error?.message || error);
    await refundPendingBets("reveal_failed").catch(() => {});
    throw error;
  }
}

export async function settleRoundWithOutcome(top, bottom, number) {
  if (!currentRound) return;

  currentRound.phase = PHASE.SETTLED;
  const walletClient = getWalletClient();
  const occurredAt = new Date().toISOString();
  const walletSettlementGroups = new Map();
  const settlementSlotsByPlayer = new Map();
  const allResolvedBets = [];

  for (const [playToken, bets] of pendingBets.entries()) {
    if (!Array.isArray(bets) || bets.length === 0) continue;
    const playerKey = bets[0]?.externalUserId || playToken;
    const walletAdapter = bets[0]?.walletAdapter || null;
    let playerTotalPayout = 0;

    for (const bet of bets) {
      const resolved = resolveBet(bet, top, bottom);
      allResolvedBets.push({ bet, resolved });
      playerTotalPayout += Number(resolved.payout || 0);
    }

    playerTotalPayout = +playerTotalPayout.toFixed(2);
    if (playerTotalPayout > 0 && walletClient?.isEnabled(walletAdapter)) {
      const settlementTranId = buildAggregatedTransactionId(
        "win",
        currentRound.id,
        playerKey
      );
      const slot = await acquireTransactionSlot(
        "settlement",
        currentRound.id,
        playerKey
      );
      if (slot.acquired) {
        const adapterKey = JSON.stringify(walletAdapter || null);
        const group = walletSettlementGroups.get(adapterKey) || {
          walletAdapter,
          settlements: [],
          slots: [],
        };
        group.settlements.push({
          userId: playerKey,
          transactionId: settlementTranId,
          winningAmt: playerTotalPayout,
        });
        group.slots.push(slot);
        walletSettlementGroups.set(adapterKey, group);
        settlementSlotsByPlayer.set(playerKey, settlementTranId);
      }
    }
  }

  const authoritativeBalancesByUser = new Map();
  for (const group of walletSettlementGroups.values()) {
    if (!walletClient?.isEnabled(group.walletAdapter)) continue;
    let committed = false;
    try {
      const settlementResult = await walletClient.settlement(
        { roundId: currentRound.id, settlements: group.settlements },
        group.walletAdapter
      );
      if (settlementResult?.balancesByUser instanceof Map) {
        for (const [uid, bal] of settlementResult.balancesByUser.entries()) {
          authoritativeBalancesByUser.set(uid, bal);
        }
      }
      if (settlementResult.ok) {
        committed = true;
      } else {
        console.error(
          "[round:settleRoundWithOutcome] managed settlement failed:",
          settlementResult.error
        );
      }
    } finally {
      for (const slot of group.slots || []) {
        await slot.release(committed);
      }
    }
  }

  for (const [playToken, bets] of pendingBets.entries()) {
    let totalStake = 0;
    let totalPayout = 0;
    const results = [];
    const uid = bets[0]?.externalUserId || playToken;
    const aggregatedSettlementTransactionId =
      settlementSlotsByPlayer.get(uid) ||
      buildAggregatedTransactionId("win", currentRound.id, uid);

    for (const bet of bets) {
      totalStake += bet.stake;
      const resolved = resolveBet(bet, top, bottom);
      totalPayout += resolved.payout;
      results.push({ ...bet, ...resolved });

      try {
        if (isDBConnected() && bet.transactionId) {
          await Bet.updateOne(
            { transactionId: bet.transactionId },
            {
              $set: {
                win: resolved.win,
                payout: resolved.payout,
                net: +(resolved.payout - bet.stake).toFixed(2),
                outcomeTop: top,
                outcomeBottom: bottom,
                outcomeNumber: number,
                ...(resolved.payout > 0
                  ? { settlementTransactionId: aggregatedSettlementTransactionId }
                  : {}),
              },
            }
          );
        }
      } catch {}

      await pushRevenueEvent({
        eventType: "bet_settled",
        idempotencyKey: `bet_settled:${bet.transactionId}`,
        integrationId: bet.integrationId || null,
        externalPlayerId: bet.externalUserId || bet.userId,
        roundId: currentRound.id,
        currency: bet.currency || getDefaultCurrency(),
        occurredAt,
        amounts: { bet: bet.stake, payout: resolved.payout, refund: 0 },
        metadata: {
          transactionId: bet.transactionId,
          aggregatedTransactionId: bet.aggregatedTransactionId || null,
          settlementCreditTransactionId:
            resolved.payout > 0 ? aggregatedSettlementTransactionId : null,
          stake: bet.stake,
          net: +(resolved.payout - bet.stake).toFixed(2),
          type: bet.type,
          selection: bet.selection,
          outcomeResult: resolved.win ? "won" : "lost",
          outcome: { top, bottom, number },
        },
      }).catch(() => null);
    }

    let authoritativeBalance = authoritativeBalancesByUser.has(uid)
      ? authoritativeBalancesByUser.get(uid)
      : null;
    try {
      const balanceResp =
        authoritativeBalance !== null
          ? { ok: true, balance: authoritativeBalance }
          : await walletClient?.getBalance(uid, bets[0]?.walletAdapter || null);
      if (balanceResp?.ok) {
        const balance = Number(balanceResp.balance ?? getBalance(uid));
        authoritativeBalance = balance;
        setBalance(uid, balance);
        const settlementCreditTransactions = bets
          .filter((bet) => Number(resolveBet(bet, top, bottom).payout || 0) > 0)
          .map((bet) => ({
            betTransactionId: bet.transactionId,
            aggregatedTransactionId: bet.aggregatedTransactionId || null,
            settlementCreditTransactionId: aggregatedSettlementTransactionId,
          }));
        if (isDBConnected()) {
          await WalletHistory.create({
            balance,
            amount: +totalPayout.toFixed(2),
            lastBalance: +(balance - totalPayout).toFixed(2),
            userId: uid,
            name: bets[0]?.userName || undefined,
            transactionId:
              totalPayout > 0
                ? aggregatedSettlementTransactionId
                : `${currentRound.id}-settlement-${shortPlayerHash(uid)}`,
            gameName: getCurrentGameName(),
            settlementId: currentRound.id,
            providerName: "Color RTP Game",
            transactionType: totalPayout > 0 ? "CR" : "DR",
            clientName: "FAIRBETS",
            action: "Settled",
            type: "game",
            pattern: null,
            description: {
              note: "Aggregated round bet settled",
              roundId: currentRound.id,
              aggregatedSettlementTransactionId:
                totalPayout > 0 ? aggregatedSettlementTransactionId : null,
              outcome: { top, bottom, number },
              totalStake: +totalStake.toFixed(2),
              totalPayout: +totalPayout.toFixed(2),
              settlementCreditTransactions,
            },
          });
        }
      }
    } catch (error) {
      console.error("Error syncing balance for", uid, error?.message);
    }

    await emitAuthoritative(
      "settlement",
      {
        roundId: currentRound.id,
        outcome: { top, bottom, number },
        results,
        ...(typeof authoritativeBalance === "number"
          ? { balance: authoritativeBalance }
          : {}),
        totals: {
          stake: +totalStake.toFixed(2),
          payout: +totalPayout.toFixed(2),
          net: +(totalPayout - totalStake).toFixed(2),
        },
      },
      { room: buildPlayerRoom(playToken) }
    );
  }

  await emitAuthoritative("round_outcome", {
    roundId: currentRound.id,
    outcome: { top, bottom, number },
  });

  updateStats({ top, bottom, number });
  await emitAuthoritative("stats_update", { history, stats });

  const roundClosedGroups = new Map();
  for (const item of allResolvedBets) {
    if (!item?.bet?.integrationId) continue;
    const key = `${item.bet.integrationId}:${item.bet.currency || getDefaultCurrency()}`;
    if (!roundClosedGroups.has(key)) {
      roundClosedGroups.set(key, {
        integrationId: item.bet.integrationId,
        currency: item.bet.currency || getDefaultCurrency(),
      });
    }
  }

  for (const group of roundClosedGroups.values()) {
    await pushRevenueEvent({
      eventType: "round_closed",
      idempotencyKey: `round_closed:${group.integrationId}:${currentRound.id}`,
      integrationId: group.integrationId,
      externalPlayerId: "system",
      roundId: currentRound.id,
      currency: group.currency,
      occurredAt,
      amounts: { bet: 0, payout: 0, refund: 0 },
      metadata: { outcome: { top, bottom, number }, totalBets: allResolvedBets.length },
    }).catch(() => null);
  }

  try {
    if (isDBConnected()) {
      await Round.updateOne(
        { roundId: currentRound.id },
        {
          $set: {
            game: getCurrentGameName(),
            phase: PHASE.SETTLED,
            revealStartAt: currentRound.revealStartAt,
            revealDuration: currentRound.revealDuration,
            outcome: { top, bottom, number },
          },
        }
      );
    }
  } catch {}
}

export function startRoundLoop() {
  if (loopInterval) {
    clearInterval(loopInterval);
  }
  loopInterval = setInterval(() => {}, 250);
}

export function stopRoundLoop() {
  if (loopInterval) {
    clearInterval(loopInterval);
    loopInterval = null;
  }
}

export function cleanupRoundTimers() {
  clearRoundTimers();
  stopRoundLoop();
}

export function getCurrentRound() {
  return currentRound;
}

export function getPendingBets() {
  return pendingBets;
}

const allowedTypes = new Set([
  "pair",
  "top",
  "bottom",
  "same",
  "different",
  "differentPairs",
  "baseTop",
  "baseBottom",
  "derivedTop",
  "derivedBottom",
  "number",
  "big",
  "small",
  "odd",
  "even",
]);

function multiplierForBetType(type, payouts = PAYOUTS) {
  switch (type) {
    case "pair":
      return payouts.pairSpecific;
    case "top":
      return payouts.topColor;
    case "bottom":
      return payouts.bottomColor;
    case "same":
      return payouts.sameAny;
    case "different":
    case "differentPairs":
      return payouts.different;
    case "baseTop":
    case "derivedTop":
      return payouts.topGroup;
    case "baseBottom":
    case "derivedBottom":
      return payouts.bottomGroup;
    case "number":
      return payouts.numberExact;
    case "big":
    case "small":
    case "odd":
    case "even":
      return payouts.halfEvenOdd;
    default:
      return 1;
  }
}

export async function addBets(
  roundId,
  socketId,
  bets,
  { COLORSParam = COLORS, playSession = null } = {}
) {
  try {
    if (!currentRound || roundId !== currentRound.id) {
      return { ok: false, error: "Round mismatch/expired." };
    }
    if (currentRound.phase !== PHASE.OPEN) {
      return { ok: false, error: "Betting closed." };
    }
    if (!Array.isArray(bets) || !bets.length) {
      return { ok: false, error: "No bets supplied." };
    }
    if (!playSession?.playToken || !playSession?.externalUserId) {
      return { ok: false, error: "Managed play session required." };
    }
    if (!getWalletClient()?.isEnabled(playSession.walletAdapter)) {
      return { ok: false, error: "Managed wallet adapter unavailable." };
    }

    const playerKey = playSession.externalUserId || playSession.playToken;
    const hasExistingRoundBet = Array.from(pendingBets.entries()).some(
      ([token, list]) =>
        token === playSession.playToken ||
        (Array.isArray(list) && list.some((b) => b.externalUserId === playerKey))
    );
    if (hasExistingRoundBet) {
      return { ok: false, error: "Bets already placed for this round." };
    }

    const slot = await acquireTransactionSlot("bet", roundId, playerKey);
    if (!slot.acquired) {
      return {
        ok: false,
        error:
          slot.reason === "in_flight"
            ? "Bet transaction already in progress for this round."
            : "Bets already placed for this round.",
      };
    }

    let committed = false;
    try {
      const aggregatedTransactionId = buildAggregatedTransactionId(
        "bet",
        roundId,
        playerKey
      );
      const normalized = [];
      let running = 0;

      for (const bet of bets) {
        const { type, selection, stake } = bet || {};
        if (!allowedTypes.has(type)) {
          return { ok: false, error: `Unknown bet type '${type}'` };
        }

        const amount = Number(stake);
        if (!(amount > 0)) return { ok: false, error: "Stake must be > 0" };
        if (amount > 1_000_000) {
          return { ok: false, error: "Stake too large (>1000000)." };
        }

        if (["pair", "top", "bottom"].includes(type) && !COLORSParam.includes(selection)) {
          return { ok: false, error: `Invalid color '${selection}'` };
        }
        if (type === "number") {
          const number = Number(selection);
          if (!Number.isInteger(number) || number < 1 || number > 36) {
            return { ok: false, error: `Invalid number '${selection}'` };
          }
        }

        running += 1;
        if (running > 200) {
          return { ok: false, error: "Too many bets this round." };
        }

        normalized.push({
          transactionId: `${aggregatedTransactionId}-${running}`,
          aggregatedTransactionId,
          playToken: playSession.playToken,
          userId: playSession.username,
          externalUserId: playSession.externalUserId,
          userName: playSession.username,
          integrationId: playSession.integrationId || null,
          currency: playSession.currency || getDefaultCurrency(),
          walletAdapter: playSession.walletAdapter || null,
          type,
          selection: selection ?? null,
          stake: +amount.toFixed(2),
        });
      }

      const totalStake = +normalized
        .reduce((sum, bet) => sum + bet.stake, 0)
        .toFixed(2);
      if (!(totalStake > 0)) {
        return { ok: false, error: "Total stake must be > 0." };
      }

      const response = await getWalletClient().placeBet(
        {
          userId: playerKey,
          transactionId: aggregatedTransactionId,
          amount: totalStake,
          gameName: getCurrentGameName(),
          roundId,
          rate: 1,
        },
        playSession.walletAdapter
      );

      if (!response?.ok) {
        return {
          ok: false,
          error: response?.error || "Managed wallet placeBet failed.",
          code: response?.code || null,
          sessionExpired: !!response?.sessionExpired,
          accepted: 0,
          transactions: [],
        };
      }

      committed = true;

      const latestBalance =
        typeof response.balance === "number" ? response.balance : null;
      if (latestBalance !== null) {
        setBalance(playerKey, latestBalance);
      }

      pendingBets.set(playSession.playToken, normalized);

      if (isDBConnected()) {
        for (const bet of normalized) {
          await Bet.create({
            game: getCurrentGameName(),
            roundId,
            socketId,
            userId: bet.externalUserId,
            userName: bet.userName,
            transactionId: bet.transactionId,
            aggregatedTransactionId,
            type: bet.type,
            selection: bet.selection,
            stake: bet.stake,
          }).catch(() => {});
        }

        const balance =
          latestBalance !== null ? latestBalance : getBalance(playerKey);
        const lastBalance =
          latestBalance !== null ? +(latestBalance + totalStake).toFixed(2) : balance;
        await WalletHistory.create({
          balance,
          amount: totalStake,
          lastBalance,
          userId: playerKey,
          name: playSession.username || undefined,
          transactionId: aggregatedTransactionId,
          gameName: getCurrentGameName(),
          settlementId: roundId,
          providerName: "Color RTP Game",
          transactionType: "DR",
          clientName: "FAIRBETS",
          action: "Place Bet",
          type: "game",
          pattern: normalized
            .map((b) => `${b.type}${b.selection != null ? `:${b.selection}` : ""}`)
            .join(","),
          description: {
            note: "Aggregated round bet placed",
            roundId,
            aggregatedTransactionId,
            totalStake,
            betCount: normalized.length,
            bets: normalized.map((b) => ({
              transactionId: b.transactionId,
              type: b.type,
              selection: b.selection,
              stake: b.stake,
            })),
          },
        }).catch(() => {});
      }

      for (const bet of normalized) {
        await pushRevenueEvent({
          eventType: "bet_placed",
          idempotencyKey: `bet_placed:${bet.transactionId}`,
          integrationId: bet.integrationId || null,
          externalPlayerId: bet.externalUserId,
          roundId,
          currency: bet.currency || getDefaultCurrency(),
          occurredAt: new Date().toISOString(),
          amounts: { bet: 0, payout: 0, refund: 0 },
          metadata: {
            transactionId: bet.transactionId,
            aggregatedTransactionId,
            stake: bet.stake,
            selection: bet.selection,
            type: bet.type,
            rate: +multiplierForBetType(bet.type).toFixed(3),
          },
        }).catch(() => null);
      }

      return {
        ok: true,
        accepted: normalized.length,
        aggregatedTransactionId,
        totalStake,
        ...(latestBalance !== null ? { balance: latestBalance } : {}),
        transactions: normalized.map((item) => ({
          transactionId: item.transactionId,
          aggregatedTransactionId,
          type: item.type,
          selection: item.selection,
          stake: item.stake,
        })),
      };
    } finally {
      await slot.release(committed);
    }
  } catch (error) {
    console.error(error);
    return { ok: false, error: "Internal error." };
  }
}

const mirrorRoundState = (payload) => {
  const shouldStartHost =
    payload.phase === PHASE.OPEN && mirroredHostRoundId !== payload.id;

  currentRound = {
    ...(currentRound || {}),
    id: payload.id,
    phase: payload.phase,
    startAt: payload.startAt,
    lockAt: payload.lockAt,
  };
  emitLocal("round_state", { ...payload, serverTime: Date.now() });

  if (shouldStartHost) {
    mirroredHostRoundId = payload.id;
    playHostOnce({}).catch((error) =>
      console.error("[mirror] host playback failed", error?.message || error)
    );
  }
};

const mirrorRevealStart = (payload) => {
  if (currentRound?.id === payload.roundId) {
    currentRound.phase = PHASE.SETTLED;
    currentRound.revealStartAt = payload.serverTime;
    currentRound.revealDuration = payload.duration;
    currentRound.outcome = payload.outcome;
  }

  emitLocal("reveal_start", payload);
  const { top, bottom } = payload.outcome || {};
  const path = buildResultVideoPath(top, bottom);
  mirrorRevealPromise = mirrorRevealPromise
    .catch(() => null)
    .then(() => playVideo(path))
    .catch((error) =>
      console.error("[mirror] reveal playback failed", error?.message || error)
    );
};

export async function applyRemoteGameEvent({ event, payload, room = null }) {
  switch (event) {
    case "round_state":
      mirrorRoundState(payload);
      break;
    case "reveal_start":
      mirrorRevealStart(payload);
      break;
    case "round_outcome":
      emitLocal("round_outcome", payload);
      break;
    case "stats_update":
      emitLocal("stats_update", payload);
      break;
    case "settlement":
      emitLocal("settlement", payload, { room });
      break;
    case "round_refunded":
      emitLocal("round_refunded", payload, { room });
      break;
    default:
      break;
  }
}

export const videoMeta = { VIDEO_DURATION_MS, VIDEO_START_EPOCH };
