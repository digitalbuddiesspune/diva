import crypto from "node:crypto";

const randomToken = (size = 24) => crypto.randomBytes(size).toString("hex");
const hashValue = (value) =>
  crypto.createHash("sha256").update(String(value || "")).digest("hex");

const sanitizeUsername = (value) => {
  const text = String(value || "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return text || "demo";
};

const buildManagedUsername = (context) => {
  const tenantSlug = context?.tenant?.slug || "tenant";
  const externalPlayerId =
    context?.session?.externalPlayerId || context?.session?.id || "player";
  return sanitizeUsername(`${tenantSlug}__${externalPlayerId}`);
};

const materializeSession = (record) => {
  if (!record) return null;
  const plain = typeof record.toObject === "function" ? record.toObject() : record;
  return {
    playToken: plain.playToken,
    mode: plain.mode || "managed",
    username: plain.username,
    externalUserId: plain.externalUserId || null,
    currency: plain.currency || null,
    locale: plain.locale || "en",
    returnUrl: plain.returnUrl || "",
    tenant: plain.tenant || null,
    game: plain.game || null,
    integration: plain.integration || null,
    integrationId: plain.integrationId || null,
    walletAdapter: plain.walletAdapter || null,
    launchSessionId: plain.launchSessionId || null,
    createdAt: plain.createdAt || new Date(),
  };
};

const isDuplicateKeyError = (error) =>
  error?.code === 11000 || error?.errorResponse?.code === 11000;

export function createPlaySessionStore({ PlaySession } = {}) {
  const sessionsByPlayToken = new Map();
  const playTokenByLaunchHash = new Map();

  const cacheSession = (session, launchHash) => {
    if (!session) return null;
    sessionsByPlayToken.set(session.playToken, session);
    if (launchHash) {
      playTokenByLaunchHash.set(launchHash, session.playToken);
    }
    return session;
  };

  return {
    async createManagedSession({ launchSessionToken, context }) {
      const launchHash = hashValue(launchSessionToken);
      const existingPlayToken = playTokenByLaunchHash.get(launchHash);
      if (existingPlayToken) {
        const existing = sessionsByPlayToken.get(existingPlayToken);
        if (existing) return existing;
      }

      if (PlaySession) {
        const existingRecord = await PlaySession.findOne({
          launchSessionTokenHash: launchHash,
        }).lean();
        if (existingRecord) {
          return cacheSession(materializeSession(existingRecord), launchHash);
        }
      }

      const session = {
        playToken: `cgs_${randomToken(24)}`,
        mode: "managed",
        username: buildManagedUsername(context),
        externalUserId:
          String(context?.session?.externalPlayerId || "").trim() || null,
        currency:
          String(context?.session?.currency || "")
            .trim()
            .toUpperCase() || null,
        locale: context?.session?.locale || "en",
        returnUrl: context?.session?.returnUrl || "",
        tenant: context?.tenant || null,
        game: context?.game || null,
        integration: context?.integration || null,
        integrationId: context?.integration?.id || null,
        walletAdapter: context?.integration?.metadata?.walletAdapter || null,
        launchSessionId: context?.session?.id || null,
        createdAt: new Date(),
      };

      if (PlaySession) {
        try {
          await PlaySession.create({
            ...session,
            launchSessionTokenHash: launchHash,
          });
        } catch (error) {
          if (!isDuplicateKeyError(error)) {
            throw error;
          }
          const existingRecord = await PlaySession.findOne({
            launchSessionTokenHash: launchHash,
          }).lean();
          if (existingRecord) {
            return cacheSession(materializeSession(existingRecord), launchHash);
          }
          throw error;
        }
      }

      return cacheSession(session, launchHash);
    },

    async createOperationsSession({
      token,
      partnerCode,
      gid,
      gameCode,
      username,
      userId,
      currency,
      lang,
      extsess,
      closeUrl,
    } = {}) {
      const normalizedToken = String(token || "").trim();
      const normalizedPartner = String(partnerCode || "").trim().toUpperCase();
      if (!normalizedToken || !normalizedPartner) {
        throw new Error("token and partner_code are required.");
      }

      const launchHash = hashValue(`operations:${normalizedPartner}:${normalizedToken}`);
      const existingPlayToken = playTokenByLaunchHash.get(launchHash);
      if (existingPlayToken) {
        const existing = sessionsByPlayToken.get(existingPlayToken);
        if (existing) return existing;
      }

      if (PlaySession) {
        const existingRecord = await PlaySession.findOne({
          launchSessionTokenHash: launchHash,
        }).lean();
        if (existingRecord) {
          return cacheSession(materializeSession(existingRecord), launchHash);
        }
      }

      const numericGid = Number(gid);
      const resolvedGid =
        Number.isFinite(numericGid) && numericGid > 0
          ? numericGid
          : String(gid || "").trim() || null;
      const safeUserId = String(userId || "").trim() || null;
      const displayName =
        String(username || safeUserId || "Player").trim() || "Player";
      const safeGameCode = String(gameCode || "").trim() || null;
      const safeExtsess = String(extsess || "").trim() || null;

      const session = {
        playToken: `cgs_op_${randomToken(24)}`,
        mode: "operations",
        username: displayName,
        externalUserId: safeUserId || normalizedToken,
        currency:
          String(currency || "")
            .trim()
            .toUpperCase() || null,
        locale: String(lang || "en").trim().toLowerCase() || "en",
        returnUrl: String(closeUrl || "").trim(),
        tenant: { slug: normalizedPartner, name: normalizedPartner },
        game: safeGameCode
          ? { id: resolvedGid, code: safeGameCode }
          : resolvedGid != null
            ? { id: resolvedGid }
            : null,
        integration: null,
        integrationId: null,
        walletAdapter: {
          type: "operations",
          enabled: true,
          token: normalizedToken,
          partnerCode: normalizedPartner,
          gid: resolvedGid,
          gameCode: safeGameCode,
          userId: safeUserId,
          extsess: safeExtsess,
        },
        launchSessionId: safeExtsess,
        createdAt: new Date(),
      };

      if (PlaySession) {
        try {
          await PlaySession.create({
            ...session,
            launchSessionTokenHash: launchHash,
          });
        } catch (error) {
          if (!isDuplicateKeyError(error)) {
            throw error;
          }
          const existingRecord = await PlaySession.findOne({
            launchSessionTokenHash: launchHash,
          }).lean();
          if (existingRecord) {
            return cacheSession(materializeSession(existingRecord), launchHash);
          }
          throw error;
        }
      }

      return cacheSession(session, launchHash);
    },

    async createLocalSession({ userId, username, currency } = {}) {
      const safeUserId = String(userId || username || "demo-player").trim() || "demo-player";
      const playToken = `cgs_local_${randomToken(24)}`;
      const launchHash = hashValue(`local:${playToken}`);
      const session = {
        playToken,
        mode: "local",
        username: sanitizeUsername(username || safeUserId),
        externalUserId: safeUserId,
        currency:
          String(currency || "")
            .trim()
            .toUpperCase() || null,
        locale: "en",
        returnUrl: "",
        tenant: { slug: "local-dev", name: "Local Dev" },
        game: null,
        integration: null,
        integrationId: null,
        walletAdapter: { type: "local", enabled: true },
        launchSessionId: null,
        createdAt: new Date(),
      };

      if (PlaySession) {
        await PlaySession.create({
          ...session,
          launchSessionTokenHash: launchHash,
        });
      }

      return cacheSession(session, launchHash);
    },

    async getByPlayToken(playToken) {
      const safePlayToken = String(playToken || "").trim();
      if (!safePlayToken) return null;
      const cached = sessionsByPlayToken.get(safePlayToken);
      if (cached) return cached;
      if (!PlaySession) return null;

      const record = await PlaySession.findOne({ playToken: safePlayToken }).lean();
      if (!record) return null;
      return cacheSession(
        materializeSession(record),
        String(record.launchSessionTokenHash || "").trim() || null
      );
    },

    async getByLaunchSessionToken(sessionToken) {
      const launchHash = hashValue(sessionToken);
      const playToken = playTokenByLaunchHash.get(launchHash);
      if (playToken) {
        const cached = sessionsByPlayToken.get(playToken);
        if (cached) return cached;
      }
      if (!PlaySession) return null;

      const record = await PlaySession.findOne({
        launchSessionTokenHash: launchHash,
      }).lean();
      if (!record) return null;
      return cacheSession(materializeSession(record), launchHash);
    },
  };
}

export { sanitizeUsername };
