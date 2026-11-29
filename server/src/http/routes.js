import { getActiveGameConfig } from "../db/models/GameConfig.js";

const readPlayToken = (req) => {
  const headerValue = req.headers["x-play-token"];
  const headerToken = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  const bodyToken = req.body?.playToken;
  const queryToken = req.query?.playToken;
  const raw = headerToken || bodyToken || queryToken;
  return raw ? String(raw).trim() || null : null;
};

const resolveIdentity = async (req, playSessionStore) => {
  const playToken = readPlayToken(req);
  if (!playToken) {
    return { error: "Missing play session." };
  }
  const playSession = await playSessionStore.getByPlayToken(playToken);
  if (!playSession) {
    return { error: "Invalid play session." };
  }
  return {
    playToken,
    playSession,
    username: playSession.username,
    externalUserId: playSession.externalUserId,
  };
};

export function registerRoutes(
  app,
  { config, currentGame, playSessionStore, controlPlaneClient, externalWallet }
) {
  app.get("/config", async (_req, res) => {
    try {
      const cfg = await getActiveGameConfig();

      const colors =
        Array.isArray(cfg?.colors) && cfg.colors.length > 0
          ? cfg.colors
          : ["red", "yellow", "blue", "green", "white", "black"];
      const baseColors =
        Array.isArray(cfg?.baseColors) && cfg.baseColors.length > 0
          ? cfg.baseColors
          : ["red", "yellow", "blue"];
      const derivedColors =
        Array.isArray(cfg?.derivedColors) && cfg.derivedColors.length > 0
          ? cfg.derivedColors
          : ["green", "black", "white"];
      const targetRTP =
        Number.isFinite(cfg?.targetRTP) && cfg.targetRTP > 0 ? cfg.targetRTP : 0.97;
      const roundDurationMs =
        Number.isFinite(cfg?.roundDurationMs) && cfg.roundDurationMs > 0
          ? cfg.roundDurationMs
          : 22000;
      const currency = cfg?.currency || {
        code: config.DEFAULT_CURRENCY || "INR",
        symbol: "₹",
        name: "Indian Rupee",
      };

      const N = colors.length;
      const P = 1 / N;
      const P_SAME = N * P * P;
      const P_DIFF = 1 - P_SAME;
      const P_GROUP = 3 / 6;
      const P_NUMBER = 1 / 36;
      const P_HALF = 1 / 2;

      let payouts = {
        pairSpecific: targetRTP / (P * P),
        topColor: targetRTP / P,
        bottomColor: targetRTP / P,
        sameAny: targetRTP / P_SAME,
        different: targetRTP / P_DIFF,
        topGroup: targetRTP / P_GROUP,
        bottomGroup: targetRTP / P_GROUP,
        numberExact: targetRTP / P_NUMBER,
        halfEvenOdd: targetRTP / P_HALF,
      };
      if (cfg?.payoutOverrides && typeof cfg.payoutOverrides === "object") {
        payouts = { ...payouts, ...cfg.payoutOverrides };
      }

      const rtpCheck = {
        pairSpecific: P * P * payouts.pairSpecific,
        topColor: P * payouts.topColor,
        bottomColor: P * payouts.bottomColor,
        sameAny: P_SAME * payouts.sameAny,
        different: P_DIFF * payouts.different,
        topGroup: P_GROUP * payouts.topGroup,
        bottomGroup: P_GROUP * payouts.bottomGroup,
        numberExact: P_NUMBER * payouts.numberExact,
        bigSmall: P_HALF * payouts.halfEvenOdd,
        oddEven: P_HALF * payouts.halfEvenOdd,
      };

      const pairs = [];
      for (let i = 0; i < colors.length; i += 1) {
        for (let j = 0; j < colors.length; j += 1) {
          pairs.push({ top: colors[i], bottom: colors[j] });
        }
      }

      res.json({
        colors,
        baseColors,
        derivedColors,
        targetRTP,
        payouts: {
          pairSpecific: +payouts.pairSpecific.toFixed(3),
          topColor: +payouts.topColor.toFixed(3),
          bottomColor: +payouts.bottomColor.toFixed(3),
          sameAny: +payouts.sameAny.toFixed(3),
          different: +payouts.different.toFixed(3),
          topGroup: +payouts.topGroup.toFixed(3),
          bottomGroup: +payouts.bottomGroup.toFixed(3),
          numberExact: +payouts.numberExact.toFixed(3),
          halfEvenOdd: +payouts.halfEvenOdd.toFixed(3),
        },
        probabilities: {
          singleColor: P,
          pairSpecific: P * P,
          sameAny: P_SAME,
          different: P_DIFF,
          groupOnPosition: P_GROUP,
          numberExact: P_NUMBER,
          half: P_HALF,
        },
        rtpCheck,
        roundDurationMs,
        numberMap: pairs.map((p, idx) => ({ n: idx + 1, ...p })),
        currency,
      });
    } catch (err) {
      console.error("[/config] failed to load config from DB:", err?.message || err);
      res.status(500).json({ error: "Failed to load config" });
    }
  });

  const formatBootstrapResponse = (session) => ({
    playToken: session.playToken,
    mode: session.mode,
    username: session.username,
    externalUserId: session.externalUserId,
    currency: session.currency || config.DEFAULT_CURRENCY,
    tenant: session.tenant,
    game: session.game,
    integration: session.integration,
    returnUrl: session.returnUrl,
    wallet: externalWallet.getAdapterSummary(session.walletAdapter),
  });

  app.post("/session/bootstrap", async (req, res) => {
    const playToken = readPlayToken(req);
    if (playToken) {
      const existing = await playSessionStore.getByPlayToken(playToken);
      if (!existing) {
        return res.status(401).json({ error: "Invalid play session." });
      }
      return res.json(formatBootstrapResponse(existing));
    }

    const sessionToken = String(req.body?.sessionToken || "").trim();
    if (!sessionToken) {
      if (!controlPlaneClient.enabled && config.ALLOW_LOCAL_DEV_SESSION) {
        const localSession = await playSessionStore.createLocalSession({
          userId: req.body?.userId,
          username: req.body?.username,
          currency: config.DEFAULT_CURRENCY,
        });
        return res.json(formatBootstrapResponse(localSession));
      }
      return res.status(400).json({ error: "sessionToken is required." });
    }

    const cached = await playSessionStore.getByLaunchSessionToken(sessionToken);
    if (cached) {
      return res.json(formatBootstrapResponse(cached));
    }

    if (!controlPlaneClient.enabled) {
      return res
        .status(400)
        .json({ error: "Control plane integration disabled." });
    }

    const result = await controlPlaneClient.consumeSession(sessionToken);
    if (!result.ok) {
      return res.status(400).json({ error: result.error });
    }

    const playSession = await playSessionStore.createManagedSession({
      launchSessionToken: sessionToken,
      context: result.data,
    });

    if (!externalWallet.isEnabled(playSession.walletAdapter)) {
      return res.status(400).json({
        error: "No managed wallet adapter configured for this session.",
      });
    }

    return res.json(formatBootstrapResponse(playSession));
  });

  app.get("/user", async (req, res) => {
    const identity = await resolveIdentity(req, playSessionStore);
    if (identity.error) {
      return res.status(401).json({ error: identity.error });
    }

    const walletResult = await externalWallet.getBalance(
      identity.externalUserId,
      identity.playSession.walletAdapter
    );
    if (!walletResult.ok) {
      return res.status(400).json({ error: walletResult.error });
    }

    return res.json({
      username: identity.username,
      externalUserId: identity.externalUserId,
      walletBalance: walletResult.balance,
      currency: identity.playSession.currency || config.DEFAULT_CURRENCY,
      mode: identity.playSession.mode || "managed",
      tenant: identity.playSession.tenant,
      game: identity.playSession.game,
      integration: identity.playSession.integration,
      returnUrl: identity.playSession.returnUrl,
      gameServerId: config.GAME_SERVER_ID,
      currentGame,
    });
  });

  app.post("/internal/getBalance", async (req, res) => {
    const identity = await resolveIdentity(req, playSessionStore);
    if (identity.error) {
      return res.status(401).json({ success: false, message: identity.error });
    }

    const walletResult = await externalWallet.getBalance(
      identity.externalUserId,
      identity.playSession.walletAdapter
    );
    if (!walletResult.ok) {
      return res
        .status(400)
        .json({ success: false, message: walletResult.error });
    }

    return res.json({
      success: true,
      balance: walletResult.balance,
      currency: identity.playSession.currency || config.DEFAULT_CURRENCY,
    });
  });
}
