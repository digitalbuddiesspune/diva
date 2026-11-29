#!/usr/bin/env node
/**
 * load_test_multi_rounds.js
 * Round-synchronized load test: EVERY user can place each round (2s cadence).
 *
 * Env vars (all optional):
 *   WS=http://localhost:8000
 *   USERS=100
 *   TOTAL_STAKE=10000
 *   BETS_PER_USER=50
 *   BETS_PER_ROUND_PER_USER=1
 *   STAKE_MIN=1
 *   STAKE_MAX=20
 *   MIN_TIME_LEFT_MS=50
 *   CHUNK_SIZE=50
 *   ROUNDS=200                // max number of OPEN phases to observe (stop earlier if all bets used)
 *   VERBOSE=1
 *   CONNECT_TIMEOUT_MS=15000
 *   OPEN_ROUND_TIMEOUT_MS=60000
 *   PLACE_BETS_TIMEOUT_MS=8000
 *   WAIT_SETTLE_TIMEOUT_MS=12000
 */

import { io } from "socket.io-client";

// ---------- CONFIG ----------
const WS = process.env.WS || "http://localhost:8000";
const USERS = parseInt(process.env.USERS || "100", 10);
const TOTAL_STAKE = parseFloat(process.env.TOTAL_STAKE || "10000");
const BETS_PER_USER = parseInt(process.env.BETS_PER_USER || "50", 10);
const BETS_PER_ROUND_PER_USER = Math.max(
  1,
  parseInt(process.env.BETS_PER_ROUND_PER_USER || "1", 10)
);
const STAKE_MIN = parseFloat(process.env.STAKE_MIN || "1");
const STAKE_MAX = parseFloat(process.env.STAKE_MAX || "20");
const MIN_TIME_LEFT_MS = parseInt(process.env.MIN_TIME_LEFT_MS || "50", 10); // for 2s rounds
const CHUNK_SIZE = Math.max(1, parseInt(process.env.CHUNK_SIZE || "50", 10));
const ROUNDS = Math.max(1, parseInt(process.env.ROUNDS || "200", 10));

const VERBOSE = process.env.VERBOSE === "1";
const CONNECT_TIMEOUT_MS = parseInt(
  process.env.CONNECT_TIMEOUT_MS || "15000",
  10
);
const OPEN_ROUND_TIMEOUT_MS = parseInt(
  process.env.OPEN_ROUND_TIMEOUT_MS || "60000",
  10
);
const PLACE_BETS_TIMEOUT_MS = parseInt(
  process.env.PLACE_BETS_TIMEOUT_MS || "8000",
  10
);
const WAIT_SETTLE_TIMEOUT_MS = parseInt(
  process.env.WAIT_SETTLE_TIMEOUT_MS || "12000",
  10
);

// ---------- CONSTANTS ----------
const TYPES = [
  "pair",
  "top",
  "bottom",
  "same",
  "different",
  "baseTop",
  "baseBottom",
  "derivedTop",
  "derivedBottom",
];
const NEED_SELECTION = new Set(["pair", "top", "bottom"]);
const COLORS = ["red", "yellow", "blue", "green", "white", "black"];

// ---------- UTILS ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => Date.now();
const randOf = (a) => a[Math.floor(Math.random() * a.length)];
const clamp2 = (n) => +n.toFixed(2);

// Random bet (type + randomized stake)
function makeBet() {
  const type = randOf(TYPES);
  const stake = STAKE_MIN + Math.random() * (STAKE_MAX - STAKE_MIN);
  const bet = { type, stake: clamp2(stake) };
  if (NEED_SELECTION.has(type)) bet.selection = randOf(COLORS);
  return bet;
}

// ---------- PLAYER ----------
class Player {
  constructor(id, ws) {
    this.id = id;
    this.s = io(ws, {
      transports: ["websocket"],
      reconnection: false,
      timeout: CONNECT_TIMEOUT_MS,
    });

    // round state
    this.round = null;
    this.skew = 0;

    // accounting
    this.totalStake = 0;
    this.totalPayout = 0;

    // per-round waiters
    this.settleWaiters = new Map(); // roundId -> [resolve]

    // first round gate
    this._readyResolve = null;
    this._ready = new Promise((res) => (this._readyResolve = res));

    this._wire();
  }

  log(...args) {
    if (VERBOSE) console.log(`[u${this.id}]`, ...args);
  }

  _wire() {
    this.s.on("connect", () => this.log("connected"));
    this.s.on("connect_error", (e) =>
      console.error(`[u${this.id}] connect_error:`, e?.message || e)
    );
    this.s.on("disconnect", (r) => this.log("disconnected", r));

    this.s.on("round_state", (r) => {
      const clientNow = Date.now();
      this.skew = Number(r.serverTime || clientNow) - clientNow;
      const prev = this.round?.phase;
      this.round = r;
      if (prev !== r.phase)
        this.log("phase:", r.phase, "timeLeft:", this.timeLeft(), "ms");
      if (this._readyResolve) {
        this._readyResolve();
        this._readyResolve = null;
      }
    });

    this.s.on("settlement", (msg) => {
      this.totalStake += Number(msg?.totals?.stake || 0);
      this.totalPayout += Number(msg?.totals?.payout || 0);
      const rid = msg?.roundId;
      if (rid && this.settleWaiters.has(rid)) {
        const q = this.settleWaiters.get(rid);
        this.settleWaiters.delete(rid);
        q.forEach((res) => res());
      }
    });
  }

  async ready() {
    return withTimeout(
      this._ready,
      CONNECT_TIMEOUT_MS,
      "timeout: no initial round_state"
    );
  }

  serverNow() {
    return Date.now() + this.skew;
  }
  timeLeft() {
    return this.round?.lockAt
      ? Math.max(0, this.round.lockAt - this.serverNow())
      : 0;
  }
  phase() {
    return this.round?.phase || "UNKNOWN";
  }

  async waitOpenWithBufferAny() {
    const t0 = now();
    while (!(this.phase() === "OPEN" && this.timeLeft() > MIN_TIME_LEFT_MS)) {
      if (now() - t0 > OPEN_ROUND_TIMEOUT_MS)
        throw new Error("open-round timeout");
      await sleep(10);
    }
  }

  async place(bets) {
    if (!bets?.length)
      return { ok: true, accepted: 0, roundId: this.round?.id };
    const roundId = this.round?.id;
    const ack = await withTimeout(
      new Promise((res) =>
        this.s.emit("place_bets", { roundId, bets }, (reply) => res(reply))
      ),
      PLACE_BETS_TIMEOUT_MS,
      "timeout: place_bets ack"
    );
    if (!ack?.ok)
      return { ok: false, error: ack?.error || "ack failed", roundId };
    return { ok: true, accepted: ack.accepted || 0, roundId };
  }

  async waitSettlement(roundId) {
    if (!roundId) return;
    if (!this.settleWaiters.has(roundId)) this.settleWaiters.set(roundId, []);
    const p = new Promise((res) => this.settleWaiters.get(roundId).push(res));
    return withTimeout(
      p,
      WAIT_SETTLE_TIMEOUT_MS,
      "timeout: settlement not received"
    );
  }

  close() {
    this.s.disconnect();
  }
}

// ---------- HELPERS ----------
function withTimeout(promise, ms, label) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(label)), ms);
    promise
      .then((v) => {
        clearTimeout(t);
        resolve(v);
      })
      .catch((e) => {
        clearTimeout(t);
        reject(e);
      });
  });
}

// Wait for ANY user to see OPEN+buffer
async function waitUntilAnyUserOpen(users) {
  const t0 = now();
  while (true) {
    const any = users.find(
      (u) => u.phase() === "OPEN" && u.timeLeft() > MIN_TIME_LEFT_MS
    );
    if (any) return;
    if (now() - t0 > OPEN_ROUND_TIMEOUT_MS)
      throw new Error("open-round timeout (any user)");
    await sleep(10);
  }
}

// ---------- MAIN ----------
(async function main() {
  console.log(`WS=${WS}`);
  console.log(
    `USERS=${USERS} TOTAL_STAKE=${TOTAL_STAKE} BETS_PER_USER=${BETS_PER_USER} BPRPU=${BETS_PER_ROUND_PER_USER} stake=[${STAKE_MIN},${STAKE_MAX}]`
  );
  if (VERBOSE)
    console.log(`ROUNDS=${ROUNDS} MIN_TIME_LEFT_MS=${MIN_TIME_LEFT_MS}`);

  // 1) connect users
  const users = Array.from({ length: USERS }, (_, i) => new Player(i, WS));
  await Promise.all(users.map((u) => u.ready()));
  console.log("All users connected and received initial round_state.");

  // 2) build per-user bet queues (randomized stakes/types)
  const perUserBets = Array.from({ length: USERS }, () => []);
  for (let u = 0; u < USERS; u++) {
    for (let i = 0; i < BETS_PER_USER; i++) perUserBets[u].push(makeBet());
  }

  // 3) scale stakes to match TOTAL_STAKE exactly
  const rawTotal = perUserBets.flat().reduce((s, b) => s + b.stake, 0);
  const scale = TOTAL_STAKE / rawTotal;
  for (let u = 0; u < USERS; u++) {
    perUserBets[u] = perUserBets[u].map((b) => ({
      ...b,
      stake: clamp2(b.stake * scale),
    }));
  }
  const scaledTotal = perUserBets.flat().reduce((s, b) => s + b.stake, 0);
  console.log(
    `Prepared ${
      USERS * BETS_PER_USER
    } bets; scaled total $${scaledTotal.toFixed(2)} (raw $${rawTotal.toFixed(
      2
    )}).`
  );

  // 4) per-user cursors
  const cursors = Array.from({ length: USERS }, () => 0);
  let roundsSeen = 0;

  // 5) loop: each OPEN round -> each user places up to BPRPU bets
  while (roundsSeen < ROUNDS) {
    // wait for next open
    await waitUntilAnyUserOpen(users);
    roundsSeen++;

    // place for ALL users (fast), respecting small 2s window
    const placements = [];
    for (let u = 0; u < USERS; u++) {
      const player = users[u];
      if (!(player.phase() === "OPEN" && player.timeLeft() > MIN_TIME_LEFT_MS))
        continue;

      // slice up to BPRPU bets from this user's queue
      const start = cursors[u];
      const end = Math.min(
        start + BETS_PER_ROUND_PER_USER,
        perUserBets[u].length
      );
      if (end <= start) continue; // this user is done

      const slice = perUserBets[u].slice(start, end);
      cursors[u] = end;

      // chunk if needed (usually small)
      if (slice.length > CHUNK_SIZE) {
        let accepted = 0,
          roundId = null;
        const chunks = [];
        for (let i = 0; i < slice.length; i += CHUNK_SIZE)
          chunks.push(slice.slice(i, i + CHUNK_SIZE));
        for (const c of chunks) {
          // try to keep same round; if flipped, stop sending for this user this round
          if (
            !(player.phase() === "OPEN" && player.timeLeft() > MIN_TIME_LEFT_MS)
          )
            break;
          const ack = await player.place(c);
          if (!ack.ok) break;
          roundId = roundId || ack.roundId;
          accepted += ack.accepted;
        }
        if (accepted > 0 && roundId) placements.push({ user: player, roundId });
      } else {
        const ack = await player.place(slice);
        if (ack.ok && ack.accepted > 0)
          placements.push({ user: player, roundId: ack.roundId });
      }
    }

    // wait for settlements of the users who placed this round
    if (placements.length) {
      await Promise.allSettled(
        placements.map(({ user, roundId }) => user.waitSettlement(roundId))
      );
    }

    // stop early if all users finished their queues
    const remaining = cursors.reduce(
      (sum, c, u) => sum + (perUserBets[u].length - c),
      0
    );
    if (remaining === 0) break;

    // otherwise, loop again; the script will see LOCKED/SETTLED then next OPEN
  }

  // 6) totals
  let stake = 0,
    payout = 0;
  for (const u of users) {
    stake += u.totalStake;
    payout += u.totalPayout;
  }
  const rtp = stake ? payout / stake : 0;

  console.log("\n=== RESULTS ===");
  console.log(`Total stake:   $${stake.toFixed(2)}`);
  console.log(`Total payout:  $${payout.toFixed(2)}`);
  console.log(`Empirical RTP: ${(rtp * 100).toFixed(3)}%`);

  if (VERBOSE) {
    console.log("\nPer-user (stake / payout / rtp):");
    users.forEach((u, idx) => {
      const ur = u.totalStake ? u.totalPayout / u.totalStake : 0;
      console.log(
        `u${String(idx).padStart(2, "0")}  $${u.totalStake.toFixed(
          2
        )}  $${u.totalPayout.toFixed(2)}  ${(ur * 100).toFixed(2)}%`
      );
    });
  }

  users.forEach((u) => u.close());
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
