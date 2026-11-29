import crypto from "node:crypto";

export const RENEW_LOCK_SCRIPT = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("pexpire", KEYS[1], ARGV[2])
end
return 0
`;

export const RELEASE_LOCK_SCRIPT = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
end
return 0
`;

export const createWorkerLock = ({ redis, config, workerId }) => {
  const token = workerId || config.WORKER_ID || crypto.randomUUID();
  const key = config.REDIS_WORKER_LOCK_KEY;
  const ttlMs = Math.max(1000, Number(config.WORKER_LOCK_TTL_MS || 15000));

  return {
    token,
    key,
    ttlMs,
    async acquire() {
      const result = await redis.set(key, token, { NX: true, PX: ttlMs });
      return result === "OK";
    },
    async renew() {
      const renewed = await redis.eval(RENEW_LOCK_SCRIPT, {
        keys: [key],
        arguments: [token, String(ttlMs)],
      });
      return Number(renewed) === 1;
    },
    async release() {
      await redis.eval(RELEASE_LOCK_SCRIPT, {
        keys: [key],
        arguments: [token],
      });
    },
    async getOwner() {
      return redis.get(key);
    },
  };
};
