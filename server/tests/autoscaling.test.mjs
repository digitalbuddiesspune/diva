import test from "node:test";
import assert from "node:assert/strict";

import { createGameCommandClient, createGameCommandWorker } from "../src/services/commandBus.js";
import { createExternalWalletClient } from "../src/services/externalWallet.js";
import { createPlaySessionStore } from "../src/services/playSessionStore.js";
import { createWorkerLock } from "../src/services/workerLock.js";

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
