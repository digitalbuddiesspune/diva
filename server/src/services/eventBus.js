const safeParse = (value) => {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
};

const channelFor = (config) =>
  `${String(config.REDIS_KEY_PREFIX || "color-rtp").trim()}:events`;

export const createGameEventPublisher = ({ redis, config }) => {
  const channel = channelFor(config);
  return {
    channel,
    async publish(event, payload, { room = null } = {}) {
      await redis.publish(
        channel,
        JSON.stringify({
          event,
          payload,
          room,
          createdAt: new Date().toISOString(),
        })
      );
    },
  };
};

export const createGameEventSubscriber = ({ redis, config }) => {
  const channel = channelFor(config);
  return {
    channel,
    async subscribe(handler) {
      await redis.subscribe(channel, async (message) => {
        const event = safeParse(message);
        if (!event?.event) return;
        await handler(event).catch((error) => {
          console.error("[eventBus] handler failed", error);
        });
      });
    },
  };
};
