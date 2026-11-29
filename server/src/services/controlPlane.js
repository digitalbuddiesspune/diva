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

const requestControlPlane = async ({
  baseUrl,
  path,
  payload,
  timeoutMs,
  gameServerKey,
  gameServerSecret,
}) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${baseUrl}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(gameServerKey ? { "x-game-server-key": gameServerKey } : {}),
        ...(gameServerSecret
          ? { "x-game-server-secret": gameServerSecret }
          : {}),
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

    if (!response.ok) {
      return {
        ok: false,
        error: readMessage(data, `Control plane error (${response.status}).`),
        data,
      };
    }

    return { ok: true, data };
  } catch (error) {
    if (error?.name === "AbortError") {
      return { ok: false, error: "Control plane request timed out." };
    }
    return {
      ok: false,
      error: error?.message || "Control plane request failed.",
    };
  } finally {
    clearTimeout(timer);
  }
};

export function createControlPlaneClient(config) {
  const baseUrl = normalizeBaseUrl(config.CONTROL_PLANE_BASE_URL);
  const gameServerKey = String(
    config.CONTROL_PLANE_GAME_SERVER_KEY || ""
  ).trim();
  const gameServerSecret = String(
    config.CONTROL_PLANE_GAME_SERVER_SECRET || ""
  ).trim();
  const timeoutMs = config.CONTROL_PLANE_TIMEOUT_MS || 8000;
  const enabled =
    !!config.CONTROL_PLANE_ENABLED &&
    !!baseUrl &&
    !!gameServerKey &&
    !!gameServerSecret;

  return {
    enabled,
    gameServerKey,
    async consumeSession(sessionToken) {
      if (!enabled) {
        return { ok: false, error: "Control plane integration disabled." };
      }
      return requestControlPlane({
        baseUrl,
        path: "/api/internal/sessions/consume",
        payload: { sessionToken },
        timeoutMs,
        gameServerKey,
        gameServerSecret,
      });
    },
    async pushRevenueEvent(event) {
      if (!enabled) {
        return { ok: false, error: "Control plane integration disabled." };
      }
      return requestControlPlane({
        baseUrl,
        path: "/api/internal/revenue/events",
        payload: event,
        timeoutMs,
        gameServerKey,
        gameServerSecret,
      });
    },
  };
}
