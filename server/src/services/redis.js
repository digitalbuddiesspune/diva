import { createClient } from "redis";

const attachLogging = (client, label) => {
  client.on("error", (error) => {
    console.error(`[redis:${label}]`, error);
  });
  return client;
};

export const createRedisConnection = (config, label = "main") =>
  attachLogging(createClient({ url: config.REDIS_URL }), label);

export const connectRedis = async (client) => {
  if (!client.isOpen) {
    await client.connect();
  }
  return client;
};

export const disconnectRedis = async (client) => {
  if (client?.isOpen) {
    await client.quit();
  }
};
