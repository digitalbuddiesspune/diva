import { useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";

import VideoSection from "./components/VideoSection";
import BettingPanel from "./components/BettingPanel";
import StatsOverlay from "./components/StatsOverlay";

import { toServerBet } from "./utils/helpers";
import { useToast } from "./components/ToastProvider";

const API = import.meta.env.VITE_API || "http://localhost:8000";
const WS_ORIGIN = import.meta.env.VITE_WS || API;
const PLAY_TOKEN_STORAGE_PREFIX = "color-rtp:play-token:";

const getLaunchParams = () => {
  try {
    const params = new URLSearchParams(window.location.search);
    const sessionToken = String(params.get("sessionToken") || "").trim();
    const userId = String(
      params.get("userId") || params.get("uid") || ""
    ).trim();
    const storageKey = sessionToken
      ? `${PLAY_TOKEN_STORAGE_PREFIX}${sessionToken}`
      : `${PLAY_TOKEN_STORAGE_PREFIX}local`;
    const resumePlayToken =
      window.sessionStorage.getItem(storageKey) || "";
    return {
      sessionToken,
      userId,
      storageKey,
      resumePlayToken: String(resumePlayToken || "").trim(),
    };
  } catch {
    return {
      sessionToken: "",
      userId: "",
      storageKey: `${PLAY_TOKEN_STORAGE_PREFIX}local`,
      resumePlayToken: "",
    };
  }
};

export default function App() {
  const toast = useToast();
  const [socket, setSocket] = useState(null);
  const [authState, setAuthState] = useState({
    loading: true,
    error: "",
  });
  const [playToken, setPlayToken] = useState(() => getLaunchParams().resumePlayToken);
  const [launchSessionToken] = useState(() => getLaunchParams().sessionToken);
  const [username, setUsername] = useState("");
  const [externalUserId, setExternalUserId] = useState("");
  const [currency, setCurrency] = useState("INR");
  const [wallet, setWallet] = useState(0);
  const [round, setRound] = useState(null);
  const [headlineOutcome, setHeadlineOutcome] = useState(null);
  const [lastSettlement, setLastSettlement] = useState(null);
  const [numberMap, setNumberMap] = useState([]);
  const [slide, setSlide] = useState(0);
  const [collapsed, setCollapsed] = useState(false);
  const [cfg, setCfg] = useState(null);
  const serverSkewRef = useRef(0);
  const [nowTs, setNowTs] = useState(Date.now());
  const [hasPlacedThisRound, setHasPlacedThisRound] = useState(false);
  const [placedTotalThisRound, setPlacedTotalThisRound] = useState(0);
  const [showResultBox, setShowResultBox] = useState(false);
  const resultTimerRef = useRef(null);
  const [acceptedBets, setAcceptedBets] = useState([]);
  const [showHeadlineHeader, setShowHeadlineHeader] = useState(false);
  const [notification, setNotification] = useState(null);
  const [betPlacedJustNow, setBetPlacedJustNow] = useState(false);
  const autoBetTimerRef = useRef(null);
  const betPlacedTimerRef = useRef(null);
  const [stats, setStats] = useState(null);
  const [history, setHistory] = useState([]);
  const [statsOpen, setStatsOpen] = useState(false);
  const [selectedChip, setSelectedChip] = useState(100);
  const [placements, setPlacements] = useState([]);
  const [chipTrayOpen, setChipTrayOpen] = useState(true);

  const buildHeaders = (includeJson = false) => {
    const headers = {};
    if (includeJson) {
      headers["Content-Type"] = "application/json";
    }
    if (playToken) {
      headers["x-play-token"] = playToken;
    }
    return headers;
  };

  const loadUser = async (tokenOverride = playToken) => {
    if (!tokenOverride) return null;
    const response = await fetch(`${API}/user`, {
      headers: {
        "x-play-token": tokenOverride,
      },
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || "Unable to load user.");
    }
    setUsername(data.username || "");
    setExternalUserId(data.externalUserId || "");
    setCurrency(data.currency || "INR");
    setWallet(Number(data.walletBalance || 0));
    return data;
  };

  const bootstrapManagedSession = async () => {
    const launchParams = getLaunchParams();
    const resumeToken = playToken || launchParams.resumePlayToken;
    const requestBootstrap = async (payload) => {
      const response = await fetch(`${API}/session/bootstrap`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json();
      return { response, data };
    };

    let result = await requestBootstrap(
      resumeToken
        ? { playToken: resumeToken }
        : {
            ...(launchSessionToken ? { sessionToken: launchSessionToken } : {}),
            ...(launchParams.userId ? { userId: launchParams.userId } : {}),
          }
    );

    if (result.response.status === 401 && resumeToken) {
      window.sessionStorage.removeItem(launchParams.storageKey);
      result = await requestBootstrap({
        ...(launchSessionToken ? { sessionToken: launchSessionToken } : {}),
        ...(launchParams.userId ? { userId: launchParams.userId } : {}),
      });
    }

    const { response, data } = result;
    if (!response.ok) {
      throw new Error(data.error || "Unable to bootstrap session.");
    }

    if (data.playToken) {
      setPlayToken(data.playToken);
      window.sessionStorage.setItem(launchParams.storageKey, data.playToken);
    }

    setUsername(data.username || "");
    setExternalUserId(data.externalUserId || "");
    setCurrency(data.currency || "INR");
    return data.playToken;
  };

  const fetchBalanceFromServer = async () => {
    const data = await loadUser();
    return typeof data?.walletBalance === "number" ? data.walletBalance : null;
  };

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        setAuthState({ loading: true, error: "" });
        const nextPlayToken = await bootstrapManagedSession();
        if (!active) return;
        await loadUser(nextPlayToken || playToken);
        if (!active) return;
        setAuthState({ loading: false, error: "" });
      } catch (error) {
        if (!active) return;
        console.error("[client] bootstrap failed", error);
        setAuthState({
          loading: false,
          error: error?.message || "Unable to start managed session.",
        });
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    fetch(`${API}/config`)
      .then((r) => r.json())
      .then((data) => {
        setCfg(data);
        setNumberMap(data.numberMap || []);
      })
      .catch(console.error);
  }, []);

  useEffect(() => {
    if (authState.loading || authState.error || !playToken) {
      return undefined;
    }

    const s = io(WS_ORIGIN, {
      transports: ["websocket"],
      auth: { playToken },
    });
    setSocket(s);

    s.on("round_state", (r) => {
      serverSkewRef.current = Number(r.serverTime || Date.now()) - Date.now();
      setRound(r);
    });
    s.on("round_outcome", (msg) => {
      setHeadlineOutcome(msg);
      setShowHeadlineHeader(true);
    });
    s.on("stats_update", (msg) => {
      setStats(msg.stats);
      setHistory(msg.history);
    });
    s.on("settlement", async (msg) => {
      setLastSettlement(msg);
      setPlacements([]);
      setHasPlacedThisRound(false);
      setPlacedTotalThisRound(0);
      setAcceptedBets([]);
      try {
        const serverBal = await fetchBalanceFromServer();
        if (typeof serverBal === "number") {
          setWallet(serverBal);
          return;
        }
      } catch (e) {
        console.error("[client] failed to sync balance after settlement:", e);
      }

      const payout = Number(msg?.totals?.payout || 0);
      if (payout > 0) {
        setWallet((w) => +(w + payout).toFixed(2));
      }
    });
    s.on("session_error", (payload) => {
      setAuthState({
        loading: false,
        error: payload?.error || "Invalid play session.",
      });
    });

    return () => {
      s.disconnect();
      setSocket(null);
    };
  }, [authState.loading, authState.error, playToken]);

  useEffect(() => {
    const id = setInterval(() => setNowTs(Date.now()), 1000 / 30);
    return () => clearInterval(id);
  }, []);

  function showNotification(message) {
    setNotification(message);
    setTimeout(() => setNotification(null), 3000);
  }

  const nowServerAligned = nowTs + serverSkewRef.current;
  const remainingMs = round?.lockAt
    ? Math.max(0, round.lockAt - nowServerAligned)
    : 0;
  const bettingOpen = round?.phase === "OPEN" && remainingMs > 0;
  const canPlaceBets = bettingOpen && !hasPlacedThisRound;

  useEffect(() => {
    const clearTimer = () => {
      if (autoBetTimerRef.current) {
        clearTimeout(autoBetTimerRef.current);
        autoBetTimerRef.current = null;
      }
    };

    if (!canPlaceBets || placements.length === 0 || !bettingOpen) {
      clearTimer();
      return;
    }

    if (autoBetTimerRef.current) return;

    const SAFETY_MS = 2000;
    const delay = Math.max(0, remainingMs - SAFETY_MS);
    autoBetTimerRef.current = setTimeout(() => {
      if (placements.length > 0 && canPlaceBets) {
        placeAllBets();
      }
      autoBetTimerRef.current = null;
    }, delay);

    return clearTimer;
  }, [placements.length, canPlaceBets, bettingOpen, round?.id, remainingMs]);

  useEffect(() => {
    if (!round) return;
    if (bettingOpen) {
      setCollapsed(false);
      setShowResultBox(false);
      setShowHeadlineHeader(false);
      setLastSettlement(null);
      if (resultTimerRef.current) {
        clearTimeout(resultTimerRef.current);
        resultTimerRef.current = null;
      }
    } else {
      setCollapsed(true);
      if (resultTimerRef.current) {
        clearTimeout(resultTimerRef.current);
      }
      resultTimerRef.current = setTimeout(() => {
        setShowResultBox(true);
      }, 5000);
    }
  }, [bettingOpen, round]);

  const [touchStartX, setTouchStartX] = useState(null);
  const [touchDeltaX, setTouchDeltaX] = useState(0);
  const onTouchStart = (e) => setTouchStartX(e.touches[0].clientX);
  const onTouchMove = (e) =>
    touchStartX != null && setTouchDeltaX(e.touches[0].clientX - touchStartX);
  const onTouchEnd = () => {
    const dx = touchDeltaX;
    setTouchStartX(null);
    setTouchDeltaX(0);
    const THRESH = 50;
    if (dx < -THRESH && slide < 1) setSlide(1);
    else if (dx > THRESH && slide > 0) setSlide(0);
  };

  function addPlacement(type, selection = null) {
    if (!canPlaceBets) return;
    if (wallet < selectedChip) {
      showNotification("Balance Not Enough");
      return;
    }
    const amt = Number(selectedChip);
    if (!(amt > 0)) return;
    const placedTotal = placements.reduce((s, p) => s + (p.amount || 0), 0);
    if (placedTotal + amt > wallet) return;

    setPlacements((prev) => {
      const key = `${type}|${selection ?? ""}`;
      const uniqueId = `${key}|${Date.now()}|${Math.random()
        .toString(36)
        .slice(2, 8)}`;
      return [...prev, { id: uniqueId, type, selection, amount: amt }];
    });
  }

  function undoPlacement() {
    setPlacements((p) => p.slice(0, -1));
  }

  function clearPlacements() {
    setPlacements([]);
  }

  function placeAllBets() {
    if (!socket || !round || placements.length === 0) return;
    if (autoBetTimerRef.current) {
      clearTimeout(autoBetTimerRef.current);
      autoBetTimerRef.current = null;
    }
    setHasPlacedThisRound(true);

    const bets = placements.map((p) =>
      toServerBet(p.type, Number(p.amount || 0), p.selection ?? null)
    );
    const total = bets.reduce((s, b) => s + Number(b.stake || 0), 0);

    if (total > wallet) {
      toast.error("Insufficient wallet balance");
      return;
    }

    socket.emit("place_bets", { roundId: round.id, bets }, async (ack) => {
      if (ack?.ok) {
        setPlacedTotalThisRound(total);
        setHasPlacedThisRound(true);
        setAcceptedBets(bets);
        setWallet((w) => +(w - total).toFixed(2));

        try {
          const serverBal = await fetchBalanceFromServer();
          if (typeof serverBal === "number") {
            setWallet(serverBal);
          }
        } catch (e) {
          console.error("[client] failed to sync balance after placing bets:", e);
        }

        if (betPlacedTimerRef.current) {
          clearTimeout(betPlacedTimerRef.current);
          betPlacedTimerRef.current = null;
        }
        setBetPlacedJustNow(true);
        betPlacedTimerRef.current = setTimeout(() => {
          setBetPlacedJustNow(false);
          betPlacedTimerRef.current = null;
        }, 2000);
      } else {
        toast.error(ack?.error || "Bet failed");
      }
    });
  }

  if (authState.loading) {
    return (
      <div className="min-h-[100vh] grid place-items-center bg-black text-white">
        Connecting to game session...
      </div>
    );
  }

  if (authState.error) {
    return (
      <div className="min-h-[100vh] grid place-items-center bg-black text-white px-6 text-center">
        <div>
          <h1 className="text-2xl font-semibold">Unable to start game session</h1>
          <p className="mt-3 text-white/70">
            {authState.error || "Something went wrong while bootstrapping the session."}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative text-white min-h-[100vh] app-bg">
      {notification && (
        <div className="fixed top-5 left-1/2 transform -translate-x-1/2 bg-red-600 text-white px-4 py-2 rounded shadow-lg z-50">
          {notification}
        </div>
      )}

      <VideoSection
        socket={socket}
        headlineOutcome={headlineOutcome}
        hasPlacedThisRound={hasPlacedThisRound}
        placedTotalThisRound={placedTotalThisRound}
        round={round}
        remainingMs={remainingMs}
        lastSettlement={lastSettlement}
        showHeadlineHeader={showHeadlineHeader}
        acceptedBets={acceptedBets}
        payouts={cfg?.payouts}
        wallet={wallet}
        betPlacedJustNow={betPlacedJustNow}
        onGameSwitcherOpen={() => setCollapsed(true)}
        onGameSwitcherClose={() => setCollapsed(false)}
        currency={currency}
        username={username}
        externalUserId={externalUserId}
      />

      <BettingPanel
        collapsed={collapsed}
        setCollapsed={setCollapsed}
        slide={slide}
        setSlide={setSlide}
        canPlaceBets={canPlaceBets}
        bettingOpen={bettingOpen}
        placements={placements}
        addPlacement={addPlacement}
        cfg={cfg}
        numberMap={numberMap}
        headlineOutcome={headlineOutcome}
        showResultBox={showResultBox}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        chipTrayOpen={chipTrayOpen}
        setChipTrayOpen={setChipTrayOpen}
        selectedChip={selectedChip}
        setSelectedChip={setSelectedChip}
        undoPlacement={undoPlacement}
        clearPlacements={clearPlacements}
        placeAllBets={placeAllBets}
        statsOpen={statsOpen}
        setStatsOpen={setStatsOpen}
      />

      <StatsOverlay
        stats={stats}
        history={history}
        statsOpen={statsOpen}
        setStatsOpen={setStatsOpen}
      />
    </div>
  );
}
