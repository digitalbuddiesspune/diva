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

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const SESSION_EXPIRED_CODES = new Set(["ERR-0011", "ERR-0012", "ERR-0013"]);
const RETRYABLE_ERROR_CODES = new Set(["ERR-0020", "ERR-0021"]);

const extractOperationsErrorCode = (data) => {
  const explicit = String(
    data?.code || data?.error_code || data?.errorCode || ""
  )
    .trim()
    .toUpperCase();
  if (explicit) return explicit;
  const text = `${data?.message ?? ""} ${data?.error ?? ""}`;
  const match = text.match(/\b(ERR-\d{4})\b/i);
  return match ? match[1].toUpperCase() : null;
};

const parseOperationsBalance = (data) => {
  for (const candidate of [data?.message, data?.balance, data?.data?.balance]) {
    if (
      candidate !== undefined &&
      candidate !== null &&
      candidate !== "" &&
      typeof candidate !== "boolean"
    ) {
      const parsed = Number(candidate);
      if (Number.isFinite(parsed)) {
        return { ok: true, balance: parsed };
      }
    }
  }
  return { ok: false, error: "Operations wallet returned invalid balance." };
};

const buildOperationsAdapter = ({
  baseUrl,
  internalKey,
  timeoutMs,
  retryAttempts = 3,
  defaultGid = 0,
  fetchImpl = globalThis.fetch,
}) => {
  const normalizedBaseUrl = normalizeBaseUrl(baseUrl);
  const maxAttempts = Math.max(1, Number(retryAttempts) || 3);

  const callOperations = async (path, payload, { retryOnTransient = false, requireStatusTrue = false } = {}) => {
    if (!normalizedBaseUrl) {
      return { ok: false, error: "Operations base URL not configured." };
    }
    if (!internalKey) {
      return { ok: false, error: "Operations internal key not configured." };
    }

    let lastResult = { ok: false, error: "Operations request failed." };

    for (let attempt = 1; attempt <= (retryOnTransient ? maxAttempts : 1); attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const response = await fetchImpl(`${normalizedBaseUrl}${path}`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Internal-Key": internalKey,
          },
          body: JSON.stringify(payload || {}),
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

        const code = extractOperationsErrorCode(data);
        const sessionExpired = SESSION_EXPIRED_CODES.has(code);
        const isTransientHttp = [502, 503, 504].includes(response.status);
        const isRetryableCode = RETRYABLE_ERROR_CODES.has(code);

        if (!response.ok || data?.status === false || (requireStatusTrue && data?.status !== true)) {
          lastResult = {
            ok: false,
            error: readMessage(data, `Operations wallet error (${response.status}).`),
            code,
            statusCode: response.status,
            sessionExpired,
            data,
          };
          if (retryOnTransient && (isTransientHttp || isRetryableCode) && attempt < maxAttempts) {
            await sleep(300 * attempt);
            continue;
          }
          return lastResult;
        }

        return { ok: true, data };
      } catch (error) {
        const isTimeout = error?.name === "AbortError";
        lastResult = {
          ok: false,
          error: isTimeout
            ? "Operations wallet request timed out."
            : error?.message || "Operations wallet request failed.",
          code: isTimeout ? "ERR-0020" : null,
          sessionExpired: false,
        };
        if (retryOnTransient && attempt < maxAttempts) {
          await sleep(300 * attempt);
          continue;
        }
        return lastResult;
      } finally {
        clearTimeout(timer);
      }
    }

    return lastResult;
  };

  const resolveGid = (adapterConfig) => {
    const raw = adapterConfig?.gid ?? defaultGid;
    const numeric = Number(raw);
    return Number.isFinite(numeric) && numeric > 0 ? numeric : raw || 0;
  };

  return {
    enabled: !!normalizedBaseUrl && !!internalKey,
    mode: "operations",
    description: "Operations internal wallet service (2051/2052)",

    async getBalance(_userId, adapterConfig = {}) {
      if (!adapterConfig?.token || !adapterConfig?.partnerCode) {
        return { ok: false, error: "Operations token and partner_code required." };
      }
      const result = await callOperations(
        "/api/v1/wallet/balance",
        {
          token: adapterConfig.token,
          partner_code: adapterConfig.partnerCode,
        },
        { retryOnTransient: true }
      );
      if (!result.ok) return result;
      const balanceResult = parseOperationsBalance(result.data);
      if (!balanceResult.ok) return balanceResult;
      return { ok: true, balance: balanceResult.balance, raw: result.data };
    },

    async placeBet({ userId, transactionId, amount, roundId }, adapterConfig = {}) {
      if (!adapterConfig?.token || !adapterConfig?.partnerCode) {
        return { ok: false, error: "Operations token and partner_code required." };
      }
      const result = await callOperations(
        "/api/v1/wallet/credit-transfer",
        {
          token: adapterConfig.token,
          partner_code: adapterConfig.partnerCode,
          gid: resolveGid(adapterConfig),
          bet: +Number(amount || 0).toFixed(2),
          win: 0,
          game_type: "spin",
          tranid: String(transactionId),
          ttype: 1,
          roundid: String(roundId || ""),
        },
        { retryOnTransient: true, requireStatusTrue: true }
      );
      if (!result.ok) return result;
      const balanceResult = parseOperationsBalance(result.data);
      if (!balanceResult.ok) return balanceResult;
      return { ok: true, balance: balanceResult.balance, raw: result.data };
    },

    async settlement({ roundId, settlements }, adapterConfig = {}) {
      const winners = Array.isArray(settlements)
        ? settlements.filter((item) => Number(item?.winningAmt) > 0)
        : [];
      const balancesByUser = new Map();
      const errors = [];

      for (const item of winners) {
        const payload = {
          ...(adapterConfig.token ? { token: adapterConfig.token } : {}),
          partner_code: adapterConfig.partnerCode,
          ...(!adapterConfig.token && (adapterConfig.userId || item.userId)
            ? { user_id: adapterConfig.userId || item.userId }
            : {}),
          gid: resolveGid(adapterConfig),
          bet: 0,
          win: +Number(item.winningAmt || 0).toFixed(2),
          game_type: "spin",
          tranid: String(item.transactionId),
          ttype: 1,
          roundid: String(roundId || ""),
        };

        const result = await callOperations("/api/v1/wallet/credit-transfer", payload, {
          retryOnTransient: true,
          requireStatusTrue: true,
        });
        if (!result.ok) {
          errors.push({
            userId: item.userId,
            transactionId: item.transactionId,
            ...result,
          });
          continue;
        }
        const balanceResult = parseOperationsBalance(result.data);
        if (balanceResult.ok) {
          balancesByUser.set(item.userId, balanceResult.balance);
        }
      }

      if (errors.length > 0) {
        return {
          ok: false,
          error: errors[0].error,
          code: errors[0].code,
          sessionExpired: errors.some((e) => e.sessionExpired),
          errors,
          balancesByUser,
        };
      }

      return {
        ok: true,
        balancesByUser,
        raw: { creditedCount: winners.length },
      };
    },

    async refund({ userId, transactionId, amount, roundId }, adapterConfig = {}) {
      const payload = {
        ...(adapterConfig.token ? { token: adapterConfig.token } : {}),
        partner_code: adapterConfig.partnerCode,
        ...(!adapterConfig.token && (adapterConfig.userId || userId)
          ? { user_id: adapterConfig.userId || userId }
          : {}),
        gid: resolveGid(adapterConfig),
        bet: +Number(amount || 0).toFixed(2),
        win: 0,
        game_type: "refund",
        tranid: String(transactionId),
        ttype: 2,
        roundid: String(roundId || ""),
      };

      const result = await callOperations("/api/v1/wallet/credit-transfer", payload, {
        retryOnTransient: true,
        requireStatusTrue: true,
      });
      if (!result.ok) return result;
      const balanceResult = parseOperationsBalance(result.data);
      return balanceResult.ok
        ? { ok: true, balance: balanceResult.balance, raw: result.data }
        : { ok: true, raw: result.data };
    },
  };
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
  async refund() {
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
    async refund({ roundId, userId, transactionId, amount }) {
      const endpointConfig = endpoints.refund || endpoints.credit;
      if (!endpointConfig) {
        return { ok: true, raw: { skipped: true } };
      }
      return sendEndpointRequest(endpointConfig, {
        roundId,
        userId,
        transactionId,
        winningAmt: amount,
        amount,
      });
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
    async refund({ userId, amount }) {
      const creditAmt = +Number(amount || 0).toFixed(2);
      if (!(creditAmt > 0)) return { ok: true, raw: { skipped: true } };
      if (useRedis()) {
        await ensureRedisBalance(userId);
        const nextBal = await redis.incrByFloat(getWalletKey(userId), creditAmt);
        return { ok: true, balance: +Number(nextBal).toFixed(2) };
      }
      const key = String(userId || "demo-player").trim() || "demo-player";
      const current = ensureMemoryBalance(key);
      const nextBalance = +(current + creditAmt).toFixed(2);
      memoryBalances.set(key, nextBalance);
      return { ok: true, balance: nextBalance };
    },
  };
};

export function createExternalWalletClient(options = {}) {
  const cfg = options?.config || options || {};
  const redis = options?.redis || null;
  const fetchImpl = options?.fetchImpl || globalThis.fetch;
  const keyPrefix = String(cfg.REDIS_KEY_PREFIX || "color-rtp").trim() || "color-rtp";
  const startBalance = Number.isFinite(Number(cfg.DUMMY_WALLET_START))
    ? Number(cfg.DUMMY_WALLET_START)
    : 5000;
  const localAdapter = buildLocalWalletAdapter({ redis, keyPrefix, startBalance });
  const operationsAdapter = buildOperationsAdapter({
    baseUrl: cfg.OPERATIONS_BASE_URL,
    internalKey: cfg.OPERATIONS_INTERNAL_KEY,
    timeoutMs: cfg.OPERATIONS_TIMEOUT_MS || 8000,
    retryAttempts: cfg.OPERATIONS_RETRY_ATTEMPTS || 3,
    defaultGid: cfg.OPERATIONS_DEFAULT_GID || 0,
    fetchImpl,
  });

  const resolveAdapter = (adapterConfig) => {
    if (!isPlainObject(adapterConfig) || adapterConfig.enabled === false) {
      return buildUnsupportedAdapter("disabled");
    }
    const type = String(adapterConfig.type || "generic-rest").toLowerCase();
    if (type === "local") {
      return localAdapter;
    }
    if (type === "operations") {
      return operationsAdapter;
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
      return resolveAdapter(adapterConfig).getBalance(userId, adapterConfig);
    },
    async placeBet(payload, adapterConfig) {
      return resolveAdapter(adapterConfig).placeBet(payload, adapterConfig);
    },
    async settlement(payload, adapterConfig) {
      return resolveAdapter(adapterConfig).settlement(payload, adapterConfig);
    },
    async refund(payload, adapterConfig) {
      return resolveAdapter(adapterConfig).refund(payload, adapterConfig);
    },
  };
}
