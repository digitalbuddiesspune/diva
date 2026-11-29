// src/App.jsx
import { useEffect, useMemo, useRef, useState } from "react";
import { io } from "socket.io-client";
import WheelChart from "./WheelChart";
import WheelChartRoulette from "./WheelChartRoulette";
import { useToast } from "./components/ToastProvider";

const API = import.meta.env.VITE_API || "http://localhost:8000";
const WS_ORIGIN = import.meta.env.VITE_WS || API;

// ---- Game constants (UI only) ----
const ALL_COLORS = ["red", "yellow", "blue", "green", "white", "black"];
const BASE_COLORS = ["red", "yellow", "blue"];
const DERIVED_COLORS = ["green", "black", "white"];

const COLOR_HEX = {
  red: "#ef4444",
  yellow: "#f59e0b",
  blue: "#3b82f6",
  green: "#22c55e",
  white: "#ffffff",
  black: "#111827",
};

// Which text color to put on a given hex background
function textOn(bg) {
  try {
    const hex = bg.replace("#", "");
    const r = parseInt(hex.substring(0, 2), 16);
    const g = parseInt(hex.substring(2, 4), 16);
    const b = parseInt(hex.substring(4, 6), 16);
    const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return L > 160 ? "#0b1220" : "#ffffff";
  } catch {
    return "#0b1220";
  }
}

// const KINDS = {
//   BASE_TOP: "baseTop",
//   BASE_BOTTOM: "baseBottom",
//   DERIVED_TOP: "derivedTop",
//   DERIVED_BOTTOM: "derivedBottom",
//   SAME_PAIR: "same",
//   DIFFERENT: "different",
// };

// add near other constants
const KINDS = {
  BASE_TOP: "baseTop",
  BASE_BOTTOM: "baseBottom",
  DERIVED_TOP: "derivedTop",
  DERIVED_BOTTOM: "derivedBottom",
  SAME_PAIR: "same",
  DIFFERENT: "different",
  // NEW:
  NUMBER: "number",
  BIG: "big",
  SMALL: "small",
  ODD: "odd",
  EVEN: "even",
};

function fmtPct(n) {
  const v = Number(n);
  return Number.isFinite(v) ? `${(v * 100).toFixed(2)}%` : "—";
}
function fmtMult(n) {
  const v = Number(n);
  return Number.isFinite(v) ? `${v.toFixed(3)}×` : "—";
}
function fmtMoney(n) {
  const v = Number(n);
  return Number.isFinite(v) ? `$${v.toFixed(2)}` : "$0.00";
}
const fmtClock = (ms) => {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
};

// ---- NEW: No client-side explosion; just validate & normalize ----
// function expandForApi(items) {
//   const allowed = new Set([
//     "pair",
//     "top",
//     "bottom",
//     "same",
//     "different",
//     "differentPairs",
//     "baseTop",
//     "baseBottom",
//     "derivedTop",
//     "derivedBottom",
//   ]);
//   const out = [];
//   for (const it of items) {
//     const amt = Number(it.stake);
//     if (!Number.isFinite(amt) || amt <= 0) continue;
//     if (!allowed.has(it.type)) continue;
//     if (["pair", "top", "bottom"].includes(it.type) && !it.selection) continue;
//     out.push({
//       type: it.type,
//       selection: it.selection ?? null,
//       stake: +amt.toFixed(2),
//     });
//   }
//   return out;
// }

// expand allowed types for payload
function expandForApi(items) {
  const allowed = new Set([
    "pair",
    "top",
    "bottom",
    "same",
    "different",
    "differentPairs",
    "baseTop",
    "baseBottom",
    "derivedTop",
    "derivedBottom",
    // NEW:
    "number",
    "big",
    "small",
    "odd",
    "even",
  ]);
  const out = [];
  for (const it of items) {
    const amt = Number(it.stake);
    if (!Number.isFinite(amt) || amt <= 0) continue;
    if (!allowed.has(it.type)) continue;
    if (["pair", "top", "bottom"].includes(it.type) && !it.selection) continue;
    if (it.type === "number") {
      if (!Number.isInteger(Number(it.selection))) continue;
    }
    out.push({
      type: it.type,
      selection: it.selection ?? null,
      stake: +amt.toFixed(2),
    });
  }
  return out;
}

// ---- UI helpers ----
function InfoStat({ label, value, accent }) {
  return (
    <div className="rounded-lg ring-1 ring-white/10 bg-white/5 px-2 py-2">
      <div className="text-slate-400">{label}</div>
      <div className={`font-semibold text-slate-100 text-sm ${accent || ""}`}>
        {value}
      </div>
    </div>
  );
}

function BetGroupButton({ label, colors, onClick, disabled }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className="rounded-lg px-3 py-2 text-xs text-left ring-1 transition bg-white/5 text-slate-200 hover:bg-white/10 ring-white/10 disabled:opacity-50 w-full"
    >
      <div className="flex items-center justify-between">
        <span>{label}</span>
        <div className="flex -space-x-1">
          {colors.map((c) => (
            <span
              key={c}
              className="inline-block h-4 w-4 rounded-full ring-1 ring-white/20"
              title={c}
              style={{ backgroundColor: COLOR_HEX[c] }}
            />
          ))}
        </div>
      </div>
      <div className="mt-1 text-[10px] text-slate-400">
        Wins if {label.includes("Top") ? "Top" : "Bottom"} is{" "}
        {colors
          .map((c, i) =>
            i ? (i === colors.length - 1 ? ` or ${c}` : `, ${c}`) : c
          )
          .join("")}
        .
      </div>
    </button>
  );
}

// function pretty(b) {
//   if (b.type === "top" && b.selection) return `Top = ${b.selection}`;
//   if (b.type === "bottom" && b.selection) return `Bottom = ${b.selection}`;
//   if (b.type === "same") return "Same Pair";
//   if (b.type === "different") return "Different Pairs";
//   if (b.type === "baseTop") return "Top = Base (R/Y/B)";
//   if (b.type === "baseBottom") return "Bottom = Base (R/Y/B)";
//   if (b.type === "derivedTop") return "Top = Derived (G/Blk/Wht)";
//   if (b.type === "derivedBottom") return "Bottom = Derived (G/Blk/Wht)";
//   return b.type;
// }

// pretty labels
function pretty(b) {
  if (b.type === "top" && b.selection) return `Top = ${b.selection}`;
  if (b.type === "bottom" && b.selection) return `Bottom = ${b.selection}`;
  if (b.type === "same") return "Same Color";
  if (b.type === "different") return "Different Colors";
  if (b.type === "baseTop") return "Top = Base (R/Y/B)";
  if (b.type === "baseBottom") return "Bottom = Base (R/Y/B)";
  if (b.type === "derivedTop") return "Top = Derived (G/Blk/Wht)";
  if (b.type === "derivedBottom") return "Bottom = Derived (G/Blk/Wht)";
  if (b.type === "number") return `Number ${b.selection}`;
  if (b.type === "big") return "Big (19–36)";
  if (b.type === "small") return "Small (1–18)";
  if (b.type === "odd") return "Odd";
  if (b.type === "even") return "Even";
  return b.type;
}

// =========================
//      MAIN COMPONENT
// =========================
export default function App() {
  const toast = useToast();
  const [cfg, setCfg] = useState(null);

  // Multiplayer WS
  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(false);

  // Server-authoritative round state
  const [round, setRound] = useState(null); // {id, phase, startAt, lockAt, serverTime}
  const serverSkewRef = useRef(0); // serverTime - clientNow at last sync

  // UI state
  const [stake, setStake] = useState("1.00");
  const [slip, setSlip] = useState([]);
  const [last, setLast] = useState(null); // my last settlement
  const [headlineOutcome, setHeadlineOutcome] = useState(null); // global outcome broadcast

  // Local timer tick (we apply skew)
  const [nowTs, setNowTs] = useState(() => Date.now());

  // inside the main component
  const [numberMap, setNumberMap] = useState([]); // [{n, top, bottom}]

  const [stats, setStats] = useState(null);
  const [history, setHistory] = useState([]);

  useEffect(() => {
    if (!socket) return;
    socket.on("stats_update", (msg) => {
      setStats(msg.stats);
      setHistory(msg.history);
    });
    return () => socket.off("stats_update");
  }, [socket]);

  // Fetch public config (RTP, payouts, probs, number map)
  useEffect(() => {
    fetch(`${API}/config`)
      .then((r) => r.json())
      .then((cfg) => {
        setCfg(cfg);
        setNumberMap(cfg.numberMap || []);
      })
      .catch(console.error);
  }, []);

  useEffect(() => {
    const id = setInterval(() => setNowTs(Date.now()), 1000 / 30);
    return () => clearInterval(id);
  }, []);

  // 100vh on mobile
  useEffect(() => {
    const setVh = () => {
      document.documentElement.style.setProperty(
        "--vh",
        `${window.innerHeight * 0.01}px`
      );
    };
    setVh();
    window.addEventListener("resize", setVh);
    window.addEventListener("orientationchange", setVh);
    return () => {
      window.removeEventListener("resize", setVh);
      window.removeEventListener("orientationchange", setVh);
    };
  }, []);

  // Fetch public config (RTP, payouts, probs)
  useEffect(() => {
    fetch(`${API}/config`)
      .then((r) => r.json())
      .then(setCfg)
      .catch(console.error);
  }, []);

  // Connect WS
  useEffect(() => {
    const s = io(WS_ORIGIN, { transports: ["websocket"] });
    setSocket(s);
    s.on("connect", () => setConnected(true));
    s.on("disconnect", () => setConnected(false));

    s.on("round_state", (r) => {
      // compute skew: serverTime - clientNow
      serverSkewRef.current = Number(r.serverTime || Date.now()) - Date.now();
      setRound(r);
    });

    s.on("round_outcome", (msg) => {
      setHeadlineOutcome(msg); // { roundId, outcome:{top,bottom} }
    });

    s.on("settlement", (msg) => {
      setLast(msg); // my personal results
      setSlip([]); // clear slip after settlement
    });

    return () => s.disconnect();
  }, []);

  // Derived time values from server lockAt with skew
  const nowServerAligned = nowTs + serverSkewRef.current;
  const remainingMs = round?.lockAt
    ? Math.max(0, round.lockAt - nowServerAligned)
    : 0;

  const durationMs = cfg?.roundDurationMs || 25_000;
  const elapsedMs = round?.startAt
    ? Math.max(0, Math.min(durationMs, nowServerAligned - round.startAt))
    : 0;
  const pct = durationMs ? Math.min(100, (elapsedMs / durationMs) * 100) : 0;

  const bettingOpen = round?.phase === "OPEN" && remainingMs > 0;

  // Slip helpers
  const totalStake = useMemo(
    () => slip.reduce((s, b) => s + Number(b.stake || 0), 0),
    [slip]
  );

  function addSingleColorBet(side, color) {
    if (!bettingOpen) return;
    const amt = Number(stake);
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error("Stake must be a positive number.");
      return;
    }
    setSlip((b) => [
      ...b,
      { type: side, selection: color, stake: +amt.toFixed(2) },
    ]);
  }

  function addGroupBet(groupKind) {
    if (!bettingOpen) return;
    const amt = Number(stake);
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error("Stake must be a positive number.");
      return;
    }
    setSlip((b) => [...b, { type: groupKind, stake: +amt.toFixed(2) }]);
  }

  function addSimple(kind) {
    if (!bettingOpen) return;
    const amt = Number(stake);
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error("Stake must be a positive number.");
      return;
    }
    setSlip((b) => [...b, { type: kind, stake: +amt.toFixed(2) }]);
  }

  function removeBet(i) {
    if (!bettingOpen) return;
    setSlip((b) => b.filter((_, idx) => idx !== i));
  }

  // Submit bets to server (WS)
  function submitSlip() {
    if (!socket) return toast.error("Not connected.");
    if (!round) return toast.error("No active round.");
    const payloadBets = expandForApi(slip);
    if (!payloadBets.length) return toast.error("No valid bets in slip.");

    socket.emit(
      "place_bets",
      { roundId: round.id, bets: payloadBets },
      (ack) => {
        if (!ack?.ok) {
          toast.error(ack?.error || "Failed to place bets.");
        } else {
          // Optional toast; we do nothing here
        }
      }
    );
  }

  // UI
  const remainingClock = fmtClock(remainingMs);

  return (
    <div
      className="bg-[#0b1220] text-slate-100 overflow-hidden"
      style={{ height: "calc(var(--vh) * 100)" }}
    >
      {/* HEADER */}
      <header className="border-b border-white/10 bg-[#0b1220]">
        <div className="px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="h-8 w-8 rounded-md bg-gradient-to-br from-emerald-400/70 to-cyan-400/70 ring-1 ring-white/20" />
            <h1 className="text-base font-semibold tracking-tight">
              Color Guess (Multiplayer)
            </h1>
            {cfg && (
              <span className="ml-2 text-xs text-slate-300">
                RTP{" "}
                <b className="text-emerald-300">{fmtPct(cfg?.targetRTP)}%</b>
              </span>
            )}
          </div>
          <div className="flex items-center gap-3">
            {/* Connection */}
            <span
              className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-[11px] font-medium ring-1 ${
                connected
                  ? "bg-cyan-500/10 text-cyan-200 ring-cyan-400/30"
                  : "bg-rose-500/10 text-rose-200 ring-rose-400/30"
              }`}
              title={connected ? "Connected" : "Disconnected"}
            >
              <span className="relative flex h-2 w-2">
                <span
                  className={`relative inline-flex h-2 w-2 rounded-full ${
                    connected ? "bg-cyan-300" : "bg-rose-300"
                  }`}
                />
              </span>
              {connected ? "Live" : "Offline"}
            </span>

            {/* Betting status */}
            <span
              className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-[11px] font-medium ring-1 ${
                bettingOpen
                  ? "bg-emerald-500/10 text-emerald-200 ring-emerald-400/30"
                  : round?.phase === "LOCKED"
                  ? "bg-amber-500/10 text-amber-200 ring-amber-400/30"
                  : "bg-rose-500/10 text-rose-200 ring-rose-400/30"
              }`}
            >
              <span className="relative flex h-2 w-2">
                <span
                  className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                    bettingOpen ? "bg-emerald-400" : "bg-rose-400"
                  }`}
                />
                <span
                  className={`relative inline-flex h-2 w-2 rounded-full ${
                    bettingOpen ? "bg-emerald-300" : "bg-rose-300"
                  }`}
                />
              </span>
              {round?.phase === "OPEN"
                ? "Betting Open"
                : round?.phase === "LOCKED"
                ? "Settling…"
                : "Closed"}
            </span>

            {/* Countdown */}
            <div
              className="text-sm font-mono tabular-nums"
              title="Time to lock"
            >
              {remainingClock}
            </div>
          </div>
        </div>

        {/* Progress bar from server startAt */}
        <div className="h-1 w-full bg-white/5">
          <div
            className="h-1 bg-gradient-to-r from-cyan-400 via-emerald-400 to-blue-400 transition-all"
            style={{ width: `${pct}%` }}
          />
        </div>
      </header>

      {/* MAIN */}
      <main className="h-[calc(100%-0px)] flex flex-col overflow-hidden">
        <div className="flex-1 overflow-auto px-4 py-4 space-y-4">
          {/* 1) BIG OUTCOME */}
          <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-4 shadow-[0_8px_30px_rgb(0,0,0,0.12)]">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-lg font-semibold">Round Outcome</h2>
              <div className="text-[11px] text-slate-400">
                Global round; auto every{" "}
                <b>{(cfg?.roundDurationMs ?? 25000) / 1000}s</b>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3">
              {["top", "bottom"].map((pos) => {
                // Prefer my personal last settlement (has same outcome), else headline broadcast
                const clr =
                  last?.outcome?.[pos] ??
                  headlineOutcome?.outcome?.[pos] ??
                  "—";
                const hex = COLOR_HEX[clr] || "#1f2937";
                const txt = last || headlineOutcome ? textOn(hex) : "#cbd5e1";
                return (
                  <div
                    key={pos}
                    className="rounded-2xl overflow-hidden ring-1 ring-white/10"
                  >
                    <div className="px-3 py-2 text-xs text-slate-300/90 border-b border-white/10 bg-white/5">
                      {pos.charAt(0).toUpperCase() + pos.slice(1)}
                    </div>
                    <div
                      className="flex h-44 sm:h-56 items-center justify-center text-3xl font-extrabold capitalize tracking-wide"
                      style={{
                        backgroundColor:
                          last || headlineOutcome ? hex : "transparent",
                        color: txt,
                      }}
                    >
                      {last || headlineOutcome ? clr : "Waiting…"}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* winning number chip (uses last or headline) */}
            {(last || headlineOutcome) && (
              <div className="mt-2 text-center text-xs text-slate-300">
                Winning Number:{" "}
                <span className="font-mono font-semibold text-slate-100">
                  {last?.outcome?.number ?? headlineOutcome?.outcome?.number}
                </span>
              </div>
            )}

            {last && (
              <div className="mt-4 rounded-2xl border border-white/10 bg-white/5 p-3">
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <InfoStat
                    label="Stake"
                    value={fmtMoney(last?.totals?.stake)}
                  />
                  <InfoStat
                    label="Payout"
                    value={fmtMoney(last?.totals?.payout)}
                  />
                  <InfoStat
                    label="Net"
                    value={fmtMoney(last?.totals?.net)}
                    accent={
                      last.totals.net >= 0
                        ? "text-emerald-300"
                        : "text-rose-300"
                    }
                  />
                </div>

                <div className="mt-3">
                  <h4 className="mb-2 font-semibold text-slate-100/90 text-sm">
                    Bet results
                  </h4>
                  <ul className="space-y-2">
                    {last.results.map((r, i) => (
                      <li
                        key={i}
                        className={`rounded-lg px-3 py-2 text-xs ring-1 ${
                          r.win
                            ? "ring-emerald-400/30 bg-emerald-500/10"
                            : "ring-white/10 bg-white/5"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-slate-200">
                            {r.type}
                            {r.selection ? `:${r.selection}` : ""} — stake{" "}
                            {fmtMoney(r.stake)}
                          </span>
                          <span
                            className={`font-semibold ${
                              r.win ? "text-emerald-200" : "text-slate-300"
                            }`}
                          >
                            {r.win
                              ? `Payout ${fmtMoney(r.payout)} ✅`
                              : "No win ❌"}
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </section>

          {/* 2) BETTING */}
          <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-4 shadow-[0_8px_30px_rgb(0,0,0,0.12)]">
            <h3 className="mb-3 text-lg font-semibold">Place Your Bets</h3>

            {/* Stake */}
            <div className="mb-3">
              <label className="mb-1 block text-xs text-slate-300">Stake</label>
              <input
                type="number"
                min="0.01"
                step="0.01"
                value={stake}
                onChange={(e) => setStake(e.target.value)}
                disabled={!bettingOpen}
                className="w-full rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-400/40 disabled:opacity-50"
                placeholder="1.00"
              />
            </div>

            {/* A) Individual Color — Top/Bottom */}
            <div className="mb-4 space-y-3">
              <div className="text-xs text-slate-300 font-semibold">
                Individual Color
              </div>

              <div>
                <div className="mb-1 text-[11px] text-slate-400">
                  Top colors
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {ALL_COLORS.map((c) => {
                    const hex = COLOR_HEX[c];
                    const txt = textOn(hex);
                    return (
                      <button
                        key={`top-${c}`}
                        onClick={() => addSingleColorBet("top", c)}
                        disabled={!bettingOpen}
                        className="w-full rounded-xl ring-1 shadow-sm transition ring-white/15 hover:ring-white/30 disabled:opacity-40"
                        style={{
                          backgroundColor: hex,
                          color: txt,
                          padding: "10px",
                        }}
                        title={`Top = ${c}`}
                      >
                        <div className="flex items-center justify-center font-semibold capitalize drop-shadow text-sm">
                          {c}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="mb-1 text-[11px] text-slate-400">
                  Bottom colors
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {ALL_COLORS.map((c) => {
                    const hex = COLOR_HEX[c];
                    const txt = textOn(hex);
                    return (
                      <button
                        key={`bottom-${c}`}
                        onClick={() => addSingleColorBet("bottom", c)}
                        disabled={!bettingOpen}
                        className="w-full rounded-xl ring-1 shadow-sm transition ring-white/15 hover:ring-white/30 disabled:opacity-40"
                        style={{
                          backgroundColor: hex,
                          color: txt,
                          padding: "10px",
                        }}
                        title={`Bottom = ${c}`}
                      >
                        <div className="flex items-center justify-center font-semibold capitalize drop-shadow text-sm">
                          {c}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* B) Group Bets */}
            <div className="mb-4">
              <div className="mb-2 text-xs text-slate-300 font-semibold">
                Groups
              </div>
              <div className="grid grid-cols-2 gap-2">
                <BetGroupButton
                  label="Base Colors — Top"
                  colors={BASE_COLORS}
                  onClick={() => addGroupBet(KINDS.BASE_TOP)}
                  disabled={!bettingOpen}
                />
                <BetGroupButton
                  label="Base Colors — Bottom"
                  colors={BASE_COLORS}
                  onClick={() => addGroupBet(KINDS.BASE_BOTTOM)}
                  disabled={!bettingOpen}
                />
                <BetGroupButton
                  label="Derived Colors — Top"
                  colors={DERIVED_COLORS}
                  onClick={() => addGroupBet(KINDS.DERIVED_TOP)}
                  disabled={!bettingOpen}
                />
                <BetGroupButton
                  label="Derived Colors — Bottom"
                  colors={DERIVED_COLORS}
                  onClick={() => addGroupBet(KINDS.DERIVED_BOTTOM)}
                  disabled={!bettingOpen}
                />
              </div>
            </div>

            {/* C) Same / Different */}
            <div className="mb-2">
              <div className="mb-2 text-xs text-slate-300 font-semibold">
                Pairs
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => addSimple(KINDS.SAME_PAIR)}
                  disabled={!bettingOpen}
                  className="rounded-lg px-3 py-2 text-xs text-left ring-1 transition bg-white/5 text-slate-200 hover:bg-white/10 ring-white/10 disabled:opacity-50"
                >
                  Same Pair
                </button>
                <button
                  onClick={() => addSimple(KINDS.DIFFERENT)}
                  disabled={!bettingOpen}
                  className="rounded-lg px-3 py-2 text-xs text-left ring-1 transition bg-white/5 text-slate-200 hover:bg-white/10 ring-white/10 disabled:opacity-50"
                >
                  Different Pairs
                </button>
              </div>
            </div>

            {/* NEW) Numbers 1..36 */}
            <div className="mb-4 space-y-2">
              <div className="text-xs text-slate-300 font-semibold flex items-center justify-between">
                <span>Numbers</span>
                <span className="text-[11px] text-slate-400">
                  Pays {fmtMult(cfg?.payouts?.numberExact)}
                </span>
              </div>

              <div className="grid grid-cols-6 gap-1.5">
                {numberMap.map(({ n, top, bottom }) => (
                  <button
                    key={n}
                    onClick={() =>
                      bettingOpen &&
                      setSlip((b) => [
                        ...b,
                        {
                          type: KINDS.NUMBER,
                          selection: n,
                          stake: +Number(stake).toFixed(2),
                        },
                      ])
                    }
                    disabled={!bettingOpen}
                    className="rounded-lg p-1 ring-1 ring-white/10 bg-white/5 hover:bg-white/10 disabled:opacity-40"
                    title={`#${n} → top:${top}, bottom:${bottom}`}
                  >
                    <div className="text-[10px] font-mono text-slate-300 text-center">
                      {n}
                    </div>
                    <div className="mt-1 flex items-center justify-center gap-0.5">
                      <span
                        className="inline-block h-2.5 w-3 rounded-sm ring-1 ring-white/20"
                        style={{ backgroundColor: COLOR_HEX[top] }}
                      />
                      <span
                        className="inline-block h-2.5 w-3 rounded-sm ring-1 ring-white/20"
                        style={{ backgroundColor: COLOR_HEX[bottom] }}
                      />
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* NEW) Big/Small + Odd/Even */}
            <div className="mb-4 grid grid-cols-2 gap-2">
              <button
                onClick={() => addSimple(KINDS.BIG)}
                disabled={!bettingOpen}
                className="rounded-lg px-3 py-2 text-sm text-left ring-1 transition bg-white/5 text-slate-200 hover:bg-white/10 ring-white/10 disabled:opacity-50"
              >
                Big (19–36){" "}
                <span className="float-right text-[11px] text-slate-400">
                  {fmtMult(cfg?.payouts?.halfEvenOdd)}
                </span>
              </button>
              <button
                onClick={() => addSimple(KINDS.SMALL)}
                disabled={!bettingOpen}
                className="rounded-lg px-3 py-2 text-sm text-left ring-1 transition bg-white/5 text-slate-200 hover:bg-white/10 ring-white/10 disabled:opacity-50"
              >
                Small (1–18){" "}
                <span className="float-right text-[11px] text-slate-400">
                  {fmtMult(cfg?.payouts?.halfEvenOdd)}
                </span>
              </button>
              <button
                onClick={() => addSimple(KINDS.ODD)}
                disabled={!bettingOpen}
                className="rounded-lg px-3 py-2 text-sm text-left ring-1 transition bg-white/5 text-slate-200 hover:bg-white/10 ring-white/10 disabled:opacity-50"
              >
                Odd{" "}
                <span className="float-right text-[11px] text-slate-400">
                  {fmtMult(cfg?.payouts?.halfEvenOdd)}
                </span>
              </button>
              <button
                onClick={() => addSimple(KINDS.EVEN)}
                disabled={!bettingOpen}
                className="rounded-lg px-3 py-2 text-sm text-left ring-1 transition bg-white/5 text-slate-200 hover:bg-white/10 ring-white/10 disabled:opacity-50"
              >
                Even{" "}
                <span className="float-right text-[11px] text-slate-400">
                  {fmtMult(cfg?.payouts?.halfEvenOdd)}
                </span>
              </button>
            </div>

            {/* Slip */}
            {!!slip.length && (
              <div className="mt-3">
                <div className="mb-2 text-xs text-slate-300">Your slip</div>
                <div className="flex flex-col gap-2">
                  {slip.map((b, i) => (
                    <div
                      key={i}
                      className="flex items-center justify-between rounded-lg bg-white/5 px-3 py-2 text-xs ring-1 ring-white/10"
                    >
                      <span className="font-mono text-slate-200">
                        {pretty(b)} — ${Number(b.stake).toFixed(2)}
                      </span>
                      <button
                        onClick={() => removeBet(i)}
                        disabled={!bettingOpen}
                        className="rounded-full bg-white/10 px-2 py-0.5 text-slate-200 hover:bg-white/20 disabled:opacity-40"
                        title="Remove"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>

                <div className="mt-2 text-xs text-slate-300/90">
                  <b>Total:</b>{" "}
                  <span className="font-mono">${totalStake.toFixed(2)}</span>
                </div>
                <div className="mt-2 text-[11px] text-slate-400">
                  Bets lock at 0s. Next round opens instantly.
                </div>

                <button
                  onClick={submitSlip}
                  disabled={!bettingOpen}
                  className="mt-3 w-full rounded-lg bg-emerald-500/90 hover:bg-emerald-500 text-slate-900 font-semibold py-2 disabled:opacity-50"
                >
                  Place {slip.length} Bet{slip.length > 1 ? "s" : ""} for This
                  Round
                </button>
              </div>
            )}
          </section>

          {/* 3) GAME INFO */}
          <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-4">
            <h4 className="mb-2 text-base font-semibold text-slate-100/90">
              Game Info
            </h4>
            {cfg ? (
              <div className="space-y-3 text-xs text-slate-300">
                <div className="flex items-center justify-between">
                  <span>Target RTP</span>
                  <span className="font-semibold text-emerald-300">
                    {(cfg.targetRTP * 100).toFixed(2)}%
                  </span>
                </div>

                <div>
                  <div className="text-slate-400 mb-1">Probabilities</div>
                  <ul className="space-y-1">
                    <li className="flex justify-between">
                      <span>Single color (top/bottom)</span>
                      <span className="font-mono">
                        {fmtPct(cfg?.probabilities?.singleColor)}
                      </span>
                    </li>
                    <li className="flex justify-between">
                      <span>Exact pair (specific)</span>
                      <span className="font-mono">
                        {fmtPct(cfg?.probabilities?.pairSpecific)}
                      </span>
                    </li>
                    <li className="flex justify-between">
                      <span>Same (any)</span>
                      <span className="font-mono">
                        {fmtPct(cfg?.probabilities?.sameAny)}
                      </span>
                    </li>
                    <li className="flex justify-between">
                      <span>Different</span>
                      <span className="font-mono">
                        {fmtPct(cfg?.probabilities?.different)}
                      </span>
                    </li>
                    <li className="flex justify-between">
                      <span>Group on position</span>
                      <span className="font-mono">
                        {fmtPct(cfg?.probabilities?.groupOnPosition)}
                      </span>
                    </li>
                  </ul>
                </div>

                <div>
                  <div className="text-slate-400 mb-1">
                    Payouts (×, stake incl.)
                  </div>
                  <ul className="space-y-1">
                    <li className="flex justify-between">
                      <span>Exact pair (specific)</span>
                      <span className="font-mono">
                        {fmtMult(cfg?.payouts?.pairSpecific)}
                      </span>
                    </li>
                    <li className="flex justify-between">
                      <span>Top = color</span>
                      <span className="font-mono">
                        {fmtMult(cfg?.payouts?.topColor)}
                      </span>
                    </li>
                    <li className="flex justify-between">
                      <span>Bottom = color</span>
                      <span className="font-mono">
                        {fmtMult(cfg?.payouts?.bottomColor)}
                      </span>
                    </li>
                    <li className="flex justify-between">
                      <span>Same Pair</span>
                      <span className="font-mono">
                        {fmtMult(cfg?.payouts?.sameAny)}
                      </span>
                    </li>
                    <li className="flex justify-between">
                      <span>Different Pairs</span>
                      <span className="font-mono">
                        {fmtMult(cfg?.payouts?.different)}
                      </span>
                    </li>
                    <li className="flex justify-between">
                      <span>Group Top (Base/Derived)</span>
                      <span className="font-mono">
                        {fmtMult(cfg?.payouts?.topGroup)}
                      </span>
                    </li>
                    <li className="flex justify-between">
                      <span>Group Bottom (Base/Derived)</span>
                      <span className="font-mono">
                        {fmtMult(cfg?.payouts?.bottomGroup)}
                      </span>
                    </li>
                  </ul>
                </div>
              </div>
            ) : (
              <div className="text-slate-400 text-xs">Loading config…</div>
            )}
          </section>

          {/* GAME STATS */}
          {stats && (
            <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-4 mt-4">
              <h4 className="mb-3 text-base font-semibold text-slate-100/90">
                Last {history.length} Game Stats
              </h4>

              <div className="flex justify-center mb-4">
                <WheelChartRoulette
                  numberCounts={stats.numberCounts}
                  size={320}
                />
              </div>

              {/* Same vs Different */}
              <div className="mb-2">
                <div className="flex justify-between text-xs text-slate-300">
                  <span>Same</span>
                  <span>
                    {((stats.same / history.length) * 100).toFixed(0)}%
                  </span>
                </div>
                <div className="h-2 bg-slate-700 rounded overflow-hidden">
                  <div
                    className="h-full bg-emerald-400"
                    style={{ width: `${(stats.same / history.length) * 100}%` }}
                  />
                </div>
              </div>
              <div className="mb-2">
                <div className="flex justify-between text-xs text-slate-300">
                  <span>Different</span>
                  <span>
                    {((stats.different / history.length) * 100).toFixed(0)}%
                  </span>
                </div>
                <div className="h-2 bg-slate-700 rounded overflow-hidden">
                  <div
                    className="h-full bg-cyan-400"
                    style={{
                      width: `${(stats.different / history.length) * 100}%`,
                    }}
                  />
                </div>
              </div>

              {/* Odd / Even */}
              <div className="grid grid-cols-2 gap-2 mt-3 text-xs">
                <div className="text-center">
                  Odd {((stats.odd / history.length) * 100).toFixed(0)}%
                </div>
                <div className="text-center">
                  Even {((stats.even / history.length) * 100).toFixed(0)}%
                </div>
              </div>
              <div className="h-2 bg-slate-700 rounded overflow-hidden">
                <div
                  className="h-full bg-rose-400 float-left"
                  style={{ width: `${(stats.odd / history.length) * 100}%` }}
                />
                <div
                  className="h-full bg-blue-400 float-right"
                  style={{ width: `${(stats.even / history.length) * 100}%` }}
                />
              </div>

              {/* Big / Small */}
              <div className="grid grid-cols-2 gap-2 mt-3 text-xs">
                <div className="text-center">
                  Big {((stats.big / history.length) * 100).toFixed(0)}%
                </div>
                <div className="text-center">
                  Small {((stats.small / history.length) * 100).toFixed(0)}%
                </div>
              </div>
              <div className="h-2 bg-slate-700 rounded overflow-hidden">
                <div
                  className="h-full bg-purple-400 float-left"
                  style={{ width: `${(stats.big / history.length) * 100}%` }}
                />
                <div
                  className="h-full bg-amber-400 float-right"
                  style={{ width: `${(stats.small / history.length) * 100}%` }}
                />
              </div>

              {/* Color distributions */}
              {/* <div className="mt-4">
                <div className="text-xs text-slate-300 mb-1">Top Colors</div>
                <div className="flex gap-1">
                  {Object.entries(stats.topColors).map(([c, v]) => (
                    <div
                      key={c}
                      className="flex-1 h-2 rounded"
                      style={{
                        backgroundColor: COLOR_HEX[c],
                        width: `${(v / history.length) * 100}%`,
                      }}
                    />
                  ))}
                </div>

                <div className="text-xs text-slate-300 mt-3 mb-1">
                  Bottom Colors
                </div>
                <div className="flex gap-1">
                  {Object.entries(stats.bottomColors).map(([c, v]) => (
                    <div
                      key={c}
                      className="flex-1 h-2 rounded"
                      style={{
                        backgroundColor: COLOR_HEX[c],
                        width: `${(v / history.length) * 100}%`,
                      }}
                    />
                  ))}
                </div>
              </div> */}
              {/* Top Colors */}
              <div className="mt-4">
                <div className="text-xs text-slate-300 mb-1">Top Colors</div>
                <div className="h-3 w-full bg-slate-700/60 rounded overflow-hidden flex">
                  {ALL_COLORS.map((c) => {
                    const v = stats?.topColors?.[c] ?? 0;
                    const pct = history.length ? (v / history.length) * 100 : 0;
                    return (
                      <div
                        key={`top-bar-${c}`}
                        className="h-full"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: COLOR_HEX[c],
                        }}
                        title={`${c}: ${pct.toFixed(1)}%`}
                      />
                    );
                  })}
                </div>
                <div className="mt-2 grid grid-cols-6 gap-2 text-[11px] text-slate-400">
                  {ALL_COLORS.map((c) => {
                    const v = stats?.topColors?.[c] ?? 0;
                    const pct = history.length ? (v / history.length) * 100 : 0;
                    return (
                      <div key={`top-label-${c}`} className="text-center">
                        <span
                          className="font-semibold"
                          style={{ color: COLOR_HEX[c] }}
                        >
                          {c[0].toUpperCase()}
                        </span>{" "}
                        {pct.toFixed(1)}%
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Bottom Colors */}
              <div className="mt-6 mb-[5rem]">
                <div className="text-xs text-slate-300 mb-1">Bottom Colors</div>
                <div className="h-3 w-full bg-slate-700/60 rounded overflow-hidden flex">
                  {ALL_COLORS.map((c) => {
                    const v = stats?.bottomColors?.[c] ?? 0;
                    const pct = history.length ? (v / history.length) * 100 : 0;
                    return (
                      <div
                        key={`bottom-bar-${c}`}
                        className="h-full"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: COLOR_HEX[c],
                        }}
                        title={`${c}: ${pct.toFixed(1)}%`}
                      />
                    );
                  })}
                </div>
                <div className="mt-2 grid grid-cols-6 gap-2 text-[11px] text-slate-400">
                  {ALL_COLORS.map((c) => {
                    const v = stats?.bottomColors?.[c] ?? 0;
                    const pct = history.length ? (v / history.length) * 100 : 0;
                    return (
                      <div key={`bottom-label-${c}`} className="text-center">
                        <span
                          className="font-semibold"
                          style={{ color: COLOR_HEX[c] }}
                        >
                          {c[0].toUpperCase()}
                        </span>{" "}
                        {pct.toFixed(1)}%
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}
