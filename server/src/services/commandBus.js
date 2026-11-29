import crypto from "node:crypto";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const safeParse = (value) => {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
};

const dedupeKeyForCommand = (command) =>
  command?.dedupeKey ? `${command.type}:${command.dedupeKey}` : null;

export const createGameCommandClient = ({ redis, config }) => {
  const queueKey = config.REDIS_COMMAND_QUEUE_KEY;
  const prefix = String(config.REDIS_KEY_PREFIX || "color-rtp").trim();
  const timeoutMs = Math.max(1000, Number(config.COMMAND_TIMEOUT_MS || 10000));

  return {
    async execute(type, payload, { dedupeKey = null } = {}) {
      const commandId = crypto.randomUUID();
      const responseKey = `${prefix}:command:response:${commandId}`;
      const command = {
        id: commandId,
        type,
        payload,
        dedupeKey,
        responseKey,
        createdAt: new Date().toISOString(),
      };

      await redis.rPush(queueKey, JSON.stringify(command));

      const startedAt = Date.now();
      while (Date.now() - startedAt < timeoutMs) {
        const response = safeParse(await redis.get(responseKey));
        if (response) {
          await redis.del(responseKey).catch(() => {});
          return response;
        }
        await sleep(50);
      }

      return { ok: false, error: "Game worker timed out." };
    },
  };
};

export const createGameCommandWorker = ({ redis, blockingRedis, config }) => {
  const queueKey = config.REDIS_COMMAND_QUEUE_KEY;
  const prefix = String(config.REDIS_KEY_PREFIX || "color-rtp").trim();
  const responseTtlSeconds = Math.max(
    10,
    Number(config.COMMAND_RESPONSE_TTL_SECONDS || 60)
  );

  const dedupeResultKey = (command) => {
    const key = dedupeKeyForCommand(command);
    return key ? `${prefix}:command:dedupe:${key}` : null;
  };

  return {
    async dequeue(timeoutSeconds = 1) {
      const result = await blockingRedis.blPop(queueKey, timeoutSeconds);
      return result?.element ? safeParse(result.element) : null;
    },
    async getDedupedResult(command) {
      const key = dedupeResultKey(command);
      return key ? safeParse(await redis.get(key)) : null;
    },
    async respond(command, result) {
      const payload = JSON.stringify(result);
      await redis.setEx(command.responseKey, responseTtlSeconds, payload);
      const key = dedupeResultKey(command);
      if (key) {
        await redis.setEx(key, responseTtlSeconds, payload);
      }
    },
  };
};
