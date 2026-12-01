import test from "node:test";
import assert from "node:assert/strict";

import { createGameCommandClient, createGameCommandWorker } from "../src/services/commandBus.js";
import { createExternalWalletClient } from "../src/services/externalWallet.js";
import { createPlaySessionStore } from "../src/services/playSessionStore.js";
import { createWorkerLock } from "../src/services/workerLock.js";
import { groupBetsByRound } from "../src/services/betHistory.js";
import {
  addBets,
  attachRuntime,
  cleanupRoundTimers,
  newRound,
  refundPendingBets,
  settleRoundWithOutcome,
} from "../src/game/round.js";

class FakeRedis {
  constructor(shared = { values: new Map(), lists: new Map() }) {
    this.shared = shared;
    this.isOpen = true;
  }
  async rPush(key, value) {
    const list = this.shared.lists.get(key) || [];
    list.push(value);
    this.shared.lists.set(key, list);
  }
  async blPop(key) {
    const list = this.shared.lists.get(key) || [];
    const element = list.shift();
    this.shared.lists.set(key, list);
    return element ? { element } : null;
  }
  async get(key) {
    return this.shared.values.get(key) || null;
  }
  async set(key, value, options = {}) {
    if (options.NX && this.shared.values.has(key)) return null;
    this.shared.values.set(key, value);
    return "OK";
  }
  async setEx(key, _ttl, value) {
    this.shared.values.set(key, value);
  }
  async del(key) {
    this.shared.values.delete(key);
  }
  async eval(_script, { keys, arguments: args }) {
    if (this.shared.values.get(keys[0]) !== args[0]) return 0;
    if (args.length > 1) return 1;
    this.shared.values.delete(keys[0]);
    return 1;
  }
}

test("command bus delivers worker response and stores dedupe result", async () => {
  const shared = { values: new Map(), lists: new Map() };
  const redis = new FakeRedis(shared);
  const blockingRedis = new FakeRedis(shared);
  const config = {
    REDIS_COMMAND_QUEUE_KEY: "test:commands",
    REDIS_KEY_PREFIX: "test",
    COMMAND_TIMEOUT_MS: 1000,
    COMMAND_RESPONSE_TTL_SECONDS: 60,
  };
  const client = createGameCommandClient({ redis, config });
  const worker = createGameCommandWorker({ redis, blockingRedis, config });

  const pending = client.execute("place_bets", { roundId: "r1" }, { dedupeKey: "d1" });
  const command = await worker.dequeue(1);
  assert.equal(command.type, "place_bets");
  await worker.respond(command, { ok: true, accepted: 1 });

  assert.deepEqual(await pending, { ok: true, accepted: 1 });
  assert.deepEqual(await worker.getDedupedResult(command), {
    ok: true,
    accepted: 1,
  });
});

test("play sessions persist across store instances", async () => {
  const records = [];
  const PlaySession = {
    async create(record) {
      records.push({ ...record });
      return record;
    },
    findOne(query) {
      return {
        async lean() {
          return (
            records.find((record) =>
              Object.entries(query).every(([key, value]) => record[key] === value)
            ) || null
          );
        },
      };
    },
  };

  const firstStore = createPlaySessionStore({ PlaySession });
  const created = await firstStore.createManagedSession({
    launchSessionToken: "launch-token",
    context: {
      tenant: { slug: "tenant" },
      session: { externalPlayerId: "player-1", currency: "INR" },
      integration: { id: "integration-1", metadata: { walletAdapter: { type: "x" } } },
    },
  });

  const secondStore = createPlaySessionStore({ PlaySession });
  const loaded = await secondStore.getByPlayToken(created.playToken);
  assert.equal(loaded.externalUserId, "player-1");
  assert.equal(loaded.integrationId, "integration-1");
});

test("play session creation is idempotent after duplicate insert race", async () => {
  const records = [
    {
      launchSessionTokenHash:
        "eb56ff819eb98066e42f2b9e97a60ed111ad6e5a72adc32794e00ccb02c18ab8",
      playToken: "cgs_existing",
      mode: "managed",
      username: "tenant__player-1",
      externalUserId: "player-1",
      integrationId: "integration-1",
    },
  ];
  const PlaySession = {
    async create() {
      const error = new Error("duplicate key");
      error.code = 11000;
      throw error;
    },
    findOne(query) {
      return {
        async lean() {
          return (
            records.find((record) =>
              Object.entries(query).every(([key, value]) => record[key] === value)
            ) || null
          );
        },
      };
    },
  };

  const store = createPlaySessionStore({ PlaySession });
  const session = await store.createManagedSession({
    launchSessionToken: "launch-token",
    context: {
      tenant: { slug: "tenant" },
      session: { externalPlayerId: "player-1" },
      integration: { id: "integration-1" },
    },
  });

  assert.equal(session.playToken, "cgs_existing");
  assert.equal(session.externalUserId, "player-1");
});

test("worker lock acquire, renew, and release are owner guarded", async () => {
  const redis = new FakeRedis();
  const config = {
    REDIS_WORKER_LOCK_KEY: "test:leader",
    WORKER_LOCK_TTL_MS: 15000,
  };
  const first = createWorkerLock({ redis, config, workerId: "worker-a" });
  const second = createWorkerLock({ redis, config, workerId: "worker-b" });

  assert.equal(await first.acquire(), true);
  assert.equal(await second.acquire(), false);
  assert.equal(await first.renew(), true);
  await second.release();
  assert.equal(await redis.get(config.REDIS_WORKER_LOCK_KEY), "worker-a");
  await first.release();
  assert.equal(await redis.get(config.REDIS_WORKER_LOCK_KEY), null);
});

test("local session and local wallet adapter support balance, bet debit, and settlement", async () => {
  const store = createPlaySessionStore();
  const session = await store.createLocalSession({
    userId: "local-u1",
    currency: "INR",
  });

  assert.equal(session.mode, "local");
  assert.equal(session.externalUserId, "local-u1");
  assert.deepEqual(session.walletAdapter, { type: "local", enabled: true });
  assert.equal((await store.getByPlayToken(session.playToken))?.username, "local-u1");

  const wallet = createExternalWalletClient({
    config: { REDIS_KEY_PREFIX: "test", DUMMY_WALLET_START: 500 },
  });
  assert.equal(wallet.isEnabled(session.walletAdapter), true);

  const initial = await wallet.getBalance("local-u1", session.walletAdapter);
  assert.deepEqual(initial, { ok: true, balance: 500 });

  const bet = await wallet.placeBet(
    { userId: "local-u1", amount: 150 },
    session.walletAdapter
  );
  assert.deepEqual(bet, { ok: true, balance: 350 });

  const over = await wallet.placeBet(
    { userId: "local-u1", amount: 400 },
    session.walletAdapter
  );
  assert.equal(over.ok, false);

  await wallet.settlement(
    { settlements: [{ userId: "local-u1", winningAmt: 200 }] },
    session.walletAdapter
  );
  const after = await wallet.getBalance("local-u1", session.walletAdapter);
  assert.deepEqual(after, { ok: true, balance: 550 });
});

test("operations session and wallet adapter support 2051 balance, 2052 debit/win, idempotent retry, expiry, and refund", async () => {
  const store = createPlaySessionStore();
  const session = await store.createOperationsSession({
    token: "1e5e5ad8-a2b09164",
    partnerCode: "alpha-test",
    gid: "1001",
    gameCode: "indian-diva",
    username: "DivaPlayer",
    userId: "u-42",
    currency: "INR",
    lang: "hi",
    extsess: "ext-99",
    closeUrl: "https://operator.example/lobby",
  });

  assert.equal(session.mode, "operations");
  assert.equal(session.username, "DivaPlayer");
  assert.equal(session.externalUserId, "u-42");
  assert.equal(session.locale, "hi");
  assert.equal(session.returnUrl, "https://operator.example/lobby");
  assert.equal(session.walletAdapter.type, "operations");
  assert.equal(session.walletAdapter.partnerCode, "ALPHA-TEST");
  assert.equal(session.walletAdapter.gid, 1001);

  const calls = [];
  let attempt = 0;
  const mockFetch = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, headers: init.headers, body });

    if (url.endsWith("/api/v1/wallet/balance")) {
      return new Response(JSON.stringify({ status: true, message: 1000.5 }), {
        status: 200,
      });
    }

    if (body.game_type === "spin" && body.bet > 0) {
      attempt += 1;
      if (attempt === 1) {
        return new Response(
          JSON.stringify({ status: false, message: "ERR-0020 temporary upstream" }),
          { status: 502 }
        );
      }
      return new Response(JSON.stringify({ status: true, message: 990.5 }), {
        status: 200,
      });
    }

    if (body.game_type === "spin" && body.win > 0) {
      return new Response(JSON.stringify({ status: true, message: 1015.5 }), {
        status: 200,
      });
    }

    if (body.game_type === "refund" && body.ttype === 2) {
      return new Response(JSON.stringify({ status: true, message: 1000.5 }), {
        status: 200,
      });
    }

    return new Response(
      JSON.stringify({ status: false, message: "ERR-0011 session expired" }),
      { status: 400 }
    );
  };

  const wallet = createExternalWalletClient({
    config: {
      OPERATIONS_BASE_URL: "https://operations.dpbossking.com",
      OPERATIONS_INTERNAL_KEY: "test-internal-key",
      OPERATIONS_TIMEOUT_MS: 2000,
      OPERATIONS_RETRY_ATTEMPTS: 3,
    },
    fetchImpl: mockFetch,
  });

  const bal = await wallet.getBalance("u-42", session.walletAdapter);
  assert.deepEqual(bal, {
    ok: true,
    balance: 1000.5,
    raw: { status: true, message: 1000.5 },
  });
  assert.equal(calls[0].headers["X-Internal-Key"], "test-internal-key");

  const betRes = await wallet.placeBet(
    { userId: "u-42", transactionId: "1001-rnd1-1", amount: 10, roundId: "rnd1" },
    session.walletAdapter
  );
  assert.equal(betRes.ok, true);
  assert.equal(betRes.balance, 990.5);
  assert.equal(calls[1].body.tranid, "1001-rnd1-1");
  assert.equal(calls[2].body.tranid, "1001-rnd1-1"); // exact same tranid on retry

  const settleRes = await wallet.settlement(
    {
      roundId: "rnd1",
      settlements: [
        { userId: "u-42", transactionId: "1001-rnd1-1:credit", winningAmt: 25 },
      ],
    },
    session.walletAdapter
  );
  assert.equal(settleRes.ok, true);
  assert.equal(settleRes.balancesByUser.get("u-42"), 1015.5);

  const refundRes = await wallet.refund(
    {
      userId: "u-42",
      transactionId: "1001-rnd1-1-refund",
      amount: 10,
      roundId: "rnd1",
    },
    session.walletAdapter
  );
  assert.equal(refundRes.ok, true);
  assert.equal(refundRes.balance, 1000.5);

  const expiredWallet = createExternalWalletClient({
    config: {
      OPERATIONS_BASE_URL: "https://operations.dpbossking.com",
      OPERATIONS_INTERNAL_KEY: "test-internal-key",
    },
    fetchImpl: async () =>
      new Response(
        JSON.stringify({ status: false, message: "ERR-0011 session expired" }),
        { status: 400 }
      ),
  });
  const expiredRes = await expiredWallet.getBalance("u-42", session.walletAdapter);
  assert.equal(expiredRes.ok, false);
  assert.equal(expiredRes.code, "ERR-0011");
  assert.equal(expiredRes.sessionExpired, true);
});

test("round aggregates multiple bets (10+20+30+40=100) into one provider bet & settlement with duplicate protection", async () => {
  const redis = new FakeRedis();
  const providerTransfers = [];
  let balance = 1000;

  const wallet = createExternalWalletClient({
    config: {
      OPERATIONS_BASE_URL: "https://operations.dpbossking.com",
      OPERATIONS_INTERNAL_KEY: "test-internal-key",
    },
    fetchImpl: async (url, init) => {
      const body = JSON.parse(init.body);
      if (url.endsWith("/api/v1/wallet/balance")) {
        return new Response(JSON.stringify({ status: true, message: balance }), {
          status: 200,
        });
      }
      providerTransfers.push(body);
      if (body.game_type === "refund") {
        balance = +(balance + Number(body.bet || 0)).toFixed(2);
      } else {
        balance = +(balance - Number(body.bet || 0) + Number(body.win || 0)).toFixed(2);
      }
      return new Response(JSON.stringify({ status: true, message: balance }), {
        status: 200,
      });
    },
  });

  const store = createPlaySessionStore();
  const session = await store.createOperationsSession({
    token: "agg-tok-1",
    partnerCode: "ALPHA-TEST",
    gid: "1001",
    gameCode: "indian-diva",
    username: "AggPlayer",
    userId: "u-agg-1",
    currency: "INR",
  });

  attachRuntime({
    config: {
      REDIS_KEY_PREFIX: "test-agg",
      DEFAULT_CURRENCY: "INR",
    },
    currentGame: "IndianDiva",
    externalWallet: wallet,
    redis,
  });

  try {
    const round = await newRound();
    const betsInput = [
      { type: "top", selection: "red", stake: 10 },
      { type: "bottom", selection: "red", stake: 20 },
      { type: "same", selection: null, stake: 30 },
      { type: "baseTop", selection: null, stake: 40 },
    ];

    const res = await addBets(round.id, "sock-1", betsInput, { playSession: session });
    assert.equal(res.ok, true);
    assert.equal(res.accepted, 4);
    assert.equal(res.totalStake, 100);
    assert.equal(res.balance, 900);
    assert.equal(res.transactions.length, 4);
    assert.deepEqual(
      res.transactions.map((t) => t.stake),
      [10, 20, 30, 40]
    );

    // Provider must receive ONE aggregated bet transaction of 100 for this round
    const debits = providerTransfers.filter((t) => t.bet > 0 && t.game_type === "spin");
    assert.equal(debits.length, 1);
    assert.equal(debits[0].bet, 100);
    assert.equal(debits[0].win, 0);
    assert.equal(debits[0].roundid, round.id);
    assert.equal(debits[0].tranid, res.aggregatedTransactionId);

    // Duplicate protection: a second bet call in the same round must be rejected
    const dupRes = await addBets(
      round.id,
      "sock-1",
      [{ type: "top", selection: "blue", stake: 50 }],
      { playSession: session }
    );
    assert.equal(dupRes.ok, false);
    assert.equal(providerTransfers.filter((t) => t.bet > 0).length, 1);

    // Outcome (red, red) wins all 4 bets -> provider must receive ONE aggregated settlement credit
    await settleRoundWithOutcome("red", "red", 1);
    const credits = providerTransfers.filter((t) => t.win > 0 && t.game_type === "spin");
    assert.equal(credits.length, 1);
    assert.equal(credits[0].bet, 0);
    assert.equal(credits[0].roundid, round.id);
    assert.ok(credits[0].win > 0);

    // Duplicate protection: settling the same round again must not send a second credit
    await settleRoundWithOutcome("red", "red", 1);
    assert.equal(providerTransfers.filter((t) => t.win > 0).length, 1);

    // New round: test aggregated refund (single refund of 100)
    const round2 = await newRound();
    const res2 = await addBets(
      round2.id,
      "sock-1",
      [
        { type: "top", selection: "blue", stake: 25 },
        { type: "bottom", selection: "yellow", stake: 75 },
      ],
      { playSession: session }
    );
    assert.equal(res2.ok, true);
    const refundOut = await refundPendingBets("test_abort");
    assert.equal(refundOut.refundedCount, 1);
    const refunds = providerTransfers.filter((t) => t.game_type === "refund");
    assert.equal(refunds.length, 1);
    assert.equal(refunds[0].bet, 100);
    assert.equal(refunds[0].ttype, 2);
    assert.equal(refunds[0].roundid, round2.id);
  } finally {
    cleanupRoundTimers();
  }
});

test("groupBetsByRound groups bets by roundId with totals, status, outcome, and individual breakdown", () => {
  const rounds = [
    {
      roundId: "rnd-100",
      game: "IndianDiva",
      phase: "SETTLED",
      outcome: { top: "red", bottom: "blue", number: 3 },
    },
    {
      roundId: "rnd-101",
      game: "IndianDiva",
      phase: "OPEN",
    },
  ];
  const bets = [
    {
      roundId: "rnd-100",
      transactionId: "bet-rnd-100-1",
      aggregatedTransactionId: "bet-rnd-100-abc",
      settlementTransactionId: "win-rnd-100-abc",
      type: "top",
      selection: "red",
      stake: 10,
      win: true,
      payout: 58.2,
      net: 48.2,
      createdAt: "2026-12-01T10:00:01.000Z",
    },
    {
      roundId: "rnd-100",
      transactionId: "bet-rnd-100-2",
      aggregatedTransactionId: "bet-rnd-100-abc",
      settlementTransactionId: "win-rnd-100-abc",
      type: "bottom",
      selection: "yellow",
      stake: 40,
      win: false,
      payout: 0,
      net: -40,
      createdAt: "2026-12-01T10:00:02.000Z",
    },
    {
      roundId: "rnd-101",
      transactionId: "bet-rnd-101-1",
      aggregatedTransactionId: "bet-rnd-101-abc",
      type: "big",
      selection: null,
      stake: 50,
      createdAt: "2026-12-01T10:01:00.000Z",
    },
  ];

  const grouped = groupBetsByRound({
    bets,
    rounds,
    orderedRoundIds: ["rnd-101", "rnd-100"],
  });

  assert.equal(grouped.length, 2);
  assert.equal(grouped[0].roundId, "rnd-101");
  assert.equal(grouped[0].status, "PENDING");
  assert.equal(grouped[0].totalStake, 50);
  assert.equal(grouped[0].bets.length, 1);

  assert.equal(grouped[1].roundId, "rnd-100");
  assert.equal(grouped[1].status, "WON");
  assert.equal(grouped[1].totalStake, 50);
  assert.equal(grouped[1].totalPayout, 58.2);
  assert.equal(grouped[1].totalNet, 8.2);
  assert.equal(grouped[1].betCount, 2);
  assert.equal(grouped[1].aggregatedTransactionId, "bet-rnd-100-abc");
  assert.deepEqual(grouped[1].outcome, { top: "red", bottom: "blue", number: 3 });
  assert.equal(grouped[1].bets.length, 2);
});
