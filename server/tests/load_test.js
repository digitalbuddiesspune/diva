#!/usr/bin/env node
/* load_test.js
 *
 * Stress test for multiplayer Color Guess:
 * - Spawns N users (socket.io-client)
 * - Places exactly TOTAL_BETS bets across them in the next OPEN round
 * - Waits for settlements and reports empirical RTP and runtime
 */

import { io } from "socket.io-client";

// ==========================
// CONFIG (tweak as needed)
// ==========================
const WS = process.env.WS || "http://localhost:8000";
const NUM_USERS = parseInt(process.env.USERS || "10", 10); // players
const TOTAL_BETS = parseInt(process.env.BETS || "1000", 10); // total bets to place
const BETS_PER_USER = Math.floor(TOTAL_BETS / NUM_USERS); // evenly distribute
const EXTRA_BETS_FOR_FIRST = TOTAL_BETS - BETS_PER_USER * NUM_USERS; // remainder -> user0
const STAKE_MIN = parseFloat(process.env.STAKE_MIN || "1"); // stake per bet (min)
const STAKE_MAX = parseFloat(process.env.STAKE_MAX || "1"); // stake per bet (max)
const MIN_TIME_LEFT_MS = parseInt(process.env.MIN_TIME_LEFT_MS || "1500", 10); // buffer
const LOG_EVERY = parseInt(process.env.LOG_EVERY || "100", 10); // progress logs

// Allowed server types (match your server)
const ALLOWED_TYPES = [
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
];

const COLORS = ["red", "yellow", "blue", "green", "white", "black"];
const NEEDS_SELECTION = new Set(["pair", "top", "bottom"]);

// Utility
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nowMs = () => Date.now();

// Random helpers
function randOf(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}
function randStake() {
  if (STAKE_MIN === STAKE_MAX) return +STAKE_MIN.toFixed(2);
  const v = STAKE_MIN + Math.random() * (STAKE_MAX - STAKE_MIN);
  return +v.toFixed(2);
}
function makeRandomBet() {
  const type = randOf(ALLOWED_TYPES);
  const bet = { type, stake: randStake() };
  if (NEEDS_SELECTION.has(type)) bet.selection = randOf(COLORS);
  return bet;
}
function chunk(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

// Player class
class Player {
  constructor(idx, wsOrigin) {
    this.idx = idx;
    this.socket = io(wsOrigin, {
      transports: ["websocket"],
      reconnection: false,
    });

    // runtime stats
    this.accepted = 0;
    this.settled = false;
    this.totalStake = 0;
    this.totalPayout = 0;

    // round sync
    this.serverSkew = 0;
    this.currentRound = null;

    // promises
    this._ready = new Promise((resolve) => (this._resolveReady = resolve));
    this._settled = new Promise((resolve) => (this._resolveSettled = resolve));

    this._wire();
  }

  _wire() {
    this.socket.on("connect", () => {
      // no-op
    });

    this.socket.on("round_state", (r) => {
      // keep track of skew (serverTime - clientNow)
      const clientNow = Date.now();
      this.serverSkew = Number(r.serverTime || clientNow) - clientNow;
      this.currentRound = r;
      if (this._resolveReady) {
        this._resolveReady();
        this._resolveReady = null;
      }
    });

    this.socket.on("settlement", (msg) => {
      // msg: { roundId, outcome:{top,bottom}, results[], totals{stake, payout, net} }
      this.totalStake += Number(msg?.totals?.stake || 0);
      this.totalPayout += Number(msg?.totals?.payout || 0);
      this.settled = true;
      if (this._resolveSettled) {
        this._resolveSettled();
        this._resolveSettled = null;
      }
    });

    this.socket.on("disconnect", () => {
      // no-op
    });
  }

  async ready() {
    return this._ready;
  }

  serverNow() {
    return Date.now() + this.serverSkew;
  }

  timeLeftMs() {
    if (!this.currentRound?.lockAt) return 0;
    return Math.max(0, this.currentRound.lockAt - this.serverNow());
  }

  phase() {
    return this.currentRound?.phase || "UNKNOWN";
  }

  async placeBets(bets) {
    return new Promise((resolve) => {
      this.socket.emit(
        "place_bets",
        { roundId: this.currentRound.id, bets },
        (ack) => {
          if (ack?.ok) {
            this.accepted += ack.accepted || 0;
            resolve({ ok: true, accepted: ack.accepted || 0 });
          } else {
            resolve({ ok: false, error: ack?.error || "unknown" });
          }
        }
      );
    });
  }

  async awaitSettlement() {
    return this._settled;
  }

  close() {
    this.socket.disconnect();
  }
}

(async function main() {
  const t0 = nowMs();
  console.log(`WS: ${WS}`);
  console.log(`Users: ${NUM_USERS}, Total bets: ${TOTAL_BETS}`);
  console.log(
    `Per-user ~ ${BETS_PER_USER} (+${EXTRA_BETS_FOR_FIRST} extra for user#0)`
  );
  console.log(`Stake range: ${STAKE_MIN} .. ${STAKE_MAX}`);

  // 1) Spawn users
  const users = Array.from({ length: NUM_USERS }, (_, i) => new Player(i, WS));
  await Promise.all(users.map((u) => u.ready()));
  console.log(`All users connected and received first round_state.`);

  // 2) Wait for an OPEN round with enough buffer
  async function waitForOpenRoundWithBuffer() {
    while (true) {
      const openUsers = users.filter(
        (u) => u.phase() === "OPEN" && u.timeLeftMs() > MIN_TIME_LEFT_MS
      );
      // require all users to be synced & open with buffer
      if (openUsers.length === users.length) return;
      await sleep(50);
    }
  }
  await waitForOpenRoundWithBuffer();

  // 3) Build 1,000 bets across users
  const allBets = [];
  for (let i = 0; i < TOTAL_BETS; i++) allBets.push(makeRandomBet());

  // Distribute evenly; add remainder to user 0
  const perUserBets = users.map(() => []);
  for (let i = 0; i < NUM_USERS; i++) {
    const count = BETS_PER_USER + (i === 0 ? EXTRA_BETS_FOR_FIRST : 0);
    perUserBets[i] = allBets.splice(0, count);
  }

  // 4) Fire them in modest chunks so we don’t blow message size limits
  const CHUNK_SIZE = 50; // tune if you like
  let totalAccepted = 0;

  const placePromises = users.map(async (u, idx) => {
    const packs = chunk(perUserBets[idx], CHUNK_SIZE);
    for (let p = 0; p < packs.length; p++) {
      // ensure still enough time in the round
      if (u.phase() !== "OPEN" || u.timeLeftMs() <= MIN_TIME_LEFT_MS) {
        // If we lost the window, wait next round
        await waitForOpenRoundWithBuffer();
      }
      const resp = await u.placeBets(packs[p]);
      if (!resp.ok) {
        console.error(`User#${u.idx} place_bets error: ${resp.error}`);
      } else {
        totalAccepted += resp.accepted;
        if (totalAccepted % LOG_EVERY === 0) {
          console.log(`Accepted so far: ${totalAccepted}`);
        }
      }
    }
  });

  await Promise.all(placePromises);
  console.log(`Submitted. Accepted total: ${totalAccepted}`);

  if (totalAccepted === 0) {
    console.error("No bets were accepted. Exiting.");
    users.forEach((u) => u.close());
    process.exit(1);
  }

  // 5) Wait for every user’s settlement for this round
  await Promise.all(users.map((u) => u.awaitSettlement()));

  // 6) Aggregate results
  let grandStake = 0;
  let grandPayout = 0;
  let grandAccepted = 0;

  users.forEach((u) => {
    grandStake += u.totalStake;
    grandPayout += u.totalPayout;
    grandAccepted += u.accepted;
  });

  const rtp = grandPayout / grandStake;
  const t1 = nowMs();
  const runtimeSec = ((t1 - t0) / 1000).toFixed(2);

  // 7) Print per-user summary (optional)
  console.log("\n=== Per-user summary ===");
  users.forEach((u) => {
    console.log(
      `User#${String(u.idx).padStart(2, "0")} | accepted=${String(
        u.accepted
      ).padStart(4, " ")} | stake=$${u.totalStake.toFixed(
        2
      )} | payout=$${u.totalPayout.toFixed(2)} | rtp=${(
        u.totalPayout / (u.totalStake || 1)
      ).toFixed(4)}`
    );
  });

  // 8) Print grand totals
  console.log("\n=== GRAND TOTALS ===");
  console.log(`Accepted bets: ${grandAccepted}`);
  console.log(`Total stake:   $${grandStake.toFixed(2)}`);
  console.log(`Total payout:  $${grandPayout.toFixed(2)}`);
  console.log(`Empirical RTP: ${(rtp * 100).toFixed(3)}%`);
  console.log(`Runtime:       ${runtimeSec}s`);

  // 9) Cleanup
  users.forEach((u) => u.close());
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
