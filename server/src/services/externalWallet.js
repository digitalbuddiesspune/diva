const isPlainObject = (value) =>
  !!value && typeof value === "object" && !Array.isArray(value);

const normalizeBaseUrl = (value) => String(value || "").trim().replace(/\/+$/, "");

const readMessage = (data, fallback) => {
  if (!data) {
    return fallback;
  }
  if (typeof data.error === "string" && data.error.trim()) {
    return data.error.trim();
  }
  if (typeof data.message === "string" && data.message.trim()) {
    return data.message.trim();
  }
  return fallback;
};

const getByPath = (value, path) =>
  String(path || "")
    .split(".")
    .filter(Boolean)
    .reduce((current, key) => (current == null ? undefined : current[key]), value);

const interpolateString = (template, variables) =>
  String(template).replace(/\{\{(\w+)\}\}/g, (_, key) => {
    const value = variables[key];
    return value === undefined || value === null ? "" : String(value);
  });

const interpolateValue = (value, variables) => {
  if (typeof value === "string") {
    return interpolateString(value, variables);
  }
  if (Array.isArray(value)) {
    return value.map((item) => interpolateValue(item, variables));
  }
  if (isPlainObject(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, entryValue]) => [
        key,
        interpolateValue(entryValue, variables),
      ])
    );
  }
  return value;
};

const requestExternal = async ({
  baseUrl,
  method = "POST",
  path,
  payload,
  timeoutMs,
  extraHeaders,
}) => {
  if (!baseUrl) {
    return { ok: false, error: "Wallet adapter base URL not configured." };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(extraHeaders || {}),
      },
      body: method === "GET" ? undefined : JSON.stringify(payload || {}),
      signal: controller.signal,
    });
    const text = await response.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = { message: text };
      }
    }
    if (!response.ok) {
      return {
        ok: false,
        error: readMessage(data, `Wallet adapter error (${response.status}).`),
        data,
      };
    }
    if (data && data.success === false) {
      return {
        ok: false,
        error: readMessage(data, "Wallet adapter error."),
        data,
      };
    }
    return { ok: true, data };
  } catch (error) {
    if (error?.name === "AbortError") {
      return { ok: false, error: "Wallet adapter request timed out." };
    }
    return {
      ok: false,
      error: error?.message || "Wallet adapter request failed.",
    };
  } finally {
    clearTimeout(timer);
  }
};

const buildAuthHeaders = (authConfig) => {
  if (!isPlainObject(authConfig)) {
    return {};
  }
  const type = String(authConfig.type || "none").toLowerCase();
  if (type === "bearer" && authConfig.token) {
    return { Authorization: `Bearer ${authConfig.token}` };
  }
  if (type === "header" && authConfig.headerName && authConfig.value) {
    return { [authConfig.headerName]: authConfig.value };
  }
  if (type === "basic" && authConfig.username && authConfig.password) {
    return {
      Authorization: `Basic ${Buffer.from(
        `${authConfig.username}:${authConfig.password}`
      ).toString("base64")}`,
    };
  }
  return {};
};

const buildUnsupportedAdapter = (type) => ({
  enabled: false,
  mode: "disabled",
  description: `Unsupported wallet adapter type: ${type}`,
  async getBalance() {
    return { ok: false, error: `Unsupported wallet adapter type: ${type}` };
  },
  async placeBet() {
    return { ok: false, error: `Unsupported wallet adapter type: ${type}` };
  },
  async settlement() {
    return { ok: false, error: `Unsupported wallet adapter type: ${type}` };
  },
});

const buildGenericRestAdapter = (adapterConfig) => {
  const baseUrl = normalizeBaseUrl(adapterConfig.baseUrl);
  const timeoutMs = Number(adapterConfig.timeoutMs) || 8000;
  const defaultHeaders = isPlainObject(adapterConfig.defaultHeaders)
    ? adapterConfig.defaultHeaders
    : {};
  const authHeaders = buildAuthHeaders(adapterConfig.auth);
  const endpoints = isPlainObject(adapterConfig.endpoints)
    ? adapterConfig.endpoints
    : {};

  const sendEndpointRequest = async (endpointConfig, variables) => {
    if (!endpointConfig?.path) {
      return { ok: false, error: "Wallet adapter endpoint path not configured." };
    }

    return requestExternal({
      method: endpointConfig.method || "POST",
      baseUrl,
      path: interpolateString(endpointConfig.path, variables),
      payload: interpolateValue(endpointConfig.body || {}, variables),
      timeoutMs,
      extraHeaders: {
        ...defaultHeaders,
        ...authHeaders,
        ...(isPlainObject(endpointConfig.headers)
          ? interpolateValue(endpointConfig.headers, variables)
          : {}),
      },
    });
  };

  const parseBalance = (data, endpointConfig) => {
    const balance = Number(getByPath(data, endpointConfig.balancePath || "balance"));
    if (!Number.isFinite(balance)) {
      return { ok: false, error: "Wallet adapter returned invalid balance." };
    }
    return { ok: true, balance };
  };

  return {
    enabled: !!baseUrl && !!endpoints.balance && !!endpoints.debit,
    mode: "generic-rest",
    description: "Generic REST wallet adapter",
    async getBalance(userId) {
      const endpointConfig = endpoints.balance;
      if (!endpointConfig) {
        return { ok: false, error: "Wallet balance endpoint not configured." };
      }
      const result = await sendEndpointRequest(endpointConfig, { userId });
      if (!result.ok) {
        return result;
      }
      const balanceResult = parseBalance(result.data, endpointConfig);
      if (!balanceResult.ok) {
        return balanceResult;
      }
      return { ok: true, balance: balanceResult.balance, raw: result.data };
    },
    async placeBet({ userId, transactionId, amount, gameName, roundId, rate }) {
      const endpointConfig = endpoints.debit;
      if (!endpointConfig) {
        return { ok: false, error: "Wallet debit endpoint not configured." };
      }
      const result = await sendEndpointRequest(endpointConfig, {
        userId,
        transactionId,
        amount,
        gameName,
        roundId,
        rate,
      });
      if (!result.ok) {
        return result;
      }
      const balanceResult = parseBalance(result.data, endpointConfig);
      if (!balanceResult.ok) {
        return balanceResult;
      }
      return { ok: true, balance: balanceResult.balance, raw: result.data };
    },
    async settlement({ roundId, settlements }) {
      const endpointConfig = endpoints.credit;
      if (!endpointConfig) {
        return { ok: true, raw: { skipped: true } };
      }
      const winners = Array.isArray(settlements)
        ? settlements.filter((item) => Number(item?.winningAmt) > 0)
        : [];
      for (const settlementItem of winners) {
        const result = await sendEndpointRequest(endpointConfig, {
          roundId,
          userId: settlementItem.userId,
          transactionId: settlementItem.transactionId,
          winningAmt: settlementItem.winningAmt,
        });
        if (!result.ok) {
          return result;
        }
      }
      return { ok: true, raw: { creditedCount: winners.length } };
    },
  };
};

const buildLocalWalletAdapter = ({ redis, keyPrefix, startBalance }) => {
  const memoryBalances = new Map();
  const getWalletKey = (userId) =>
    `${keyPrefix}:local-wallet:${String(userId || "demo-player").trim() || "demo-player"}`;

  const useRedis = () => !!redis?.isOpen;

  const ensureMemoryBalance = (userId) => {
    const key = String(userId || "demo-player").trim() || "demo-player";
    if (!memoryBalances.has(key)) {
      memoryBalances.set(key, +Number(startBalance).toFixed(2));
    }
    return memoryBalances.get(key);
  };

  const ensureRedisBalance = async (userId) => {
    const key = getWalletKey(userId);
    await redis.set(key, String(startBalance), { NX: true });
    const raw = await redis.get(key);
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? +parsed.toFixed(2) : startBalance;
  };

  return {
    enabled: true,
    mode: "local",
    description: "Local demo wallet adapter",
    async getBalance(userId) {
      if (useRedis()) {
        const balance = await ensureRedisBalance(userId);
        return { ok: true, balance };
      }
      return { ok: true, balance: ensureMemoryBalance(userId) };
    },
    async placeBet({ userId, amount }) {
      const stake = +Number(amount || 0).toFixed(2);
      if (!(stake > 0)) {
        return { ok: false, error: "Stake must be > 0." };
      }

      if (useRedis()) {
        const result = await redis.eval(
          `
          local key = KEYS[1]
          local startVal = tonumber(ARGV[1])
          local stake = tonumber(ARGV[2])
          local cur = redis.call('GET', key)
          if not cur then
            redis.call('SET', key, tostring(startVal))
            cur = startVal
          else
            cur = tonumber(cur)
          end
          if cur < stake then
            return {0, tostring(cur)}
          end
          local nextBal = math.floor((cur - stake) * 100 + 0.5) / 100
          redis.call('SET', key, tostring(nextBal))
          return {1, tostring(nextBal)}
          `,
          {
            keys: [getWalletKey(userId)],
            arguments: [String(startBalance), String(stake)],
          }
        );
        const ok = Number(result?.[0]) === 1;
        const balance = +Number(result?.[1] || 0).toFixed(2);
        if (!ok) {
          return { ok: false, error: "Insufficient wallet balance.", balance };
        }
        return { ok: true, balance };
      }

      const key = String(userId || "demo-player").trim() || "demo-player";
      const current = ensureMemoryBalance(key);
      if (current < stake) {
        return { ok: false, error: "Insufficient wallet balance.", balance: current };
      }
      const nextBalance = +(current - stake).toFixed(2);
      memoryBalances.set(key, nextBalance);
      return { ok: true, balance: nextBalance };
    },
    async settlement({ settlements }) {
      const winners = Array.isArray(settlements)
        ? settlements.filter((item) => Number(item?.winningAmt) > 0)
        : [];
      for (const item of winners) {
        const creditAmt = +Number(item.winningAmt).toFixed(2);
        if (useRedis()) {
          await ensureRedisBalance(item.userId);
          await redis.incrByFloat(getWalletKey(item.userId), creditAmt);
        } else {
          const key = String(item.userId || "demo-player").trim() || "demo-player";
          const current = ensureMemoryBalance(key);
          memoryBalances.set(key, +(current + creditAmt).toFixed(2));
        }
      }
      return { ok: true, raw: { creditedCount: winners.length } };
    },
  };
};

export function createExternalWalletClient(options = {}) {
  const cfg = options?.config || options || {};
  const redis = options?.redis || null;
  const keyPrefix = String(cfg.REDIS_KEY_PREFIX || "color-rtp").trim() || "color-rtp";
  const startBalance = Number.isFinite(Number(cfg.DUMMY_WALLET_START))
    ? Number(cfg.DUMMY_WALLET_START)
    : 5000;
  const localAdapter = buildLocalWalletAdapter({ redis, keyPrefix, startBalance });

  const resolveAdapter = (adapterConfig) => {
    if (!isPlainObject(adapterConfig) || adapterConfig.enabled === false) {
      return buildUnsupportedAdapter("disabled");
    }
    const type = String(adapterConfig.type || "generic-rest").toLowerCase();
    if (type === "local") {
      return localAdapter;
    }
    if (type !== "generic-rest") {
      return buildUnsupportedAdapter(type);
    }
    return buildGenericRestAdapter(adapterConfig);
  };

  return {
    isEnabled(adapterConfig) {
      return !!resolveAdapter(adapterConfig).enabled;
    },
    getMode(adapterConfig) {
      return resolveAdapter(adapterConfig).mode || "disabled";
    },
    getAdapterSummary(adapterConfig) {
      const adapter = resolveAdapter(adapterConfig);
      return {
        enabled: !!adapter.enabled,
        mode: adapter.mode || "disabled",
        description: adapter.description || "No wallet adapter configured",
      };
    },
    async getBalance(userId, adapterConfig) {
      return resolveAdapter(adapterConfig).getBalance(userId);
    },
    async placeBet(payload, adapterConfig) {
      return resolveAdapter(adapterConfig).placeBet(payload);
    },
    async settlement(payload, adapterConfig) {
      return resolveAdapter(adapterConfig).settlement(payload);
    },
  };
}
