import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, ChevronUp, Copy, RefreshCw } from "lucide-react";
import { BikiniIcon } from "./Icons";
import { COLOR_HEX } from "../utils/constants";
import { getCurrencySymbol } from "../utils/helpers";

const BET_TYPE_LABELS = {
  same: "Same Pair",
  different: "Different Pairs",
  differentPairs: "Different Pairs",
  baseTop: "Top Base",
  derivedTop: "Top Derived",
  baseBottom: "Bottom Base",
  derivedBottom: "Bottom Derived",
  big: "Big (19–36)",
  small: "Small (1–18)",
  odd: "Odd",
  even: "Even",
};

const capitalize = (val) => {
  const s = String(val || "").trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : "";
};

const formatBetLabel = (type, selection) => {
  if (type === "top") return `Top · ${capitalize(selection)}`;
  if (type === "bottom") return `Bottom · ${capitalize(selection)}`;
  if (type === "pair") return `Pair · ${capitalize(selection)}`;
  if (type === "number") return `Number #${selection}`;
  return BET_TYPE_LABELS[type] || capitalize(type);
};

const formatTime = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
};

const formatAmount = (value, symbol) => {
  const num = Number(value || 0);
  return `${symbol}${num.toLocaleString(undefined, {
    minimumFractionDigits: num % 1 ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
};

const STATUS_BADGE = {
  WON: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40",
  LOST: "bg-rose-500/20 text-rose-300 border-rose-500/40",
  PENDING: "bg-amber-500/20 text-amber-300 border-amber-500/40",
};

export default function HistoryOverlay({
  apiBase,
  playToken,
  currency = "INR",
  historyOpen,
  setHistoryOpen,
}) {
  const [rounds, setRounds] = useState([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [totalRounds, setTotalRounds] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [expandedRounds, setExpandedRounds] = useState(() => new Set());
  const [copiedId, setCopiedId] = useState(null);

  const copyText = async (text, key) => {
    if (!text) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const el = document.createElement("textarea");
        el.value = text;
        el.setAttribute("readonly", "");
        el.style.position = "fixed";
        el.style.opacity = "0";
        document.body.appendChild(el);
        el.select();
        document.execCommand("copy");
        document.body.removeChild(el);
      }
      setCopiedId(key);
      setTimeout(() => {
        setCopiedId((cur) => (cur === key ? null : cur));
      }, 1500);
    } catch {}
  };

  const symbol = getCurrencySymbol(currency);

  const loadHistory = useCallback(
    async (targetPage = 1, append = false) => {
      if (!playToken) return;
      setLoading(true);
      setError("");
      try {
        const res = await fetch(
          `${apiBase}/bets/history?page=${targetPage}&limit=20`,
          {
            headers: {
              "x-play-token": playToken,
            },
          }
        );
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || "Failed to load bet history.");
        }
        const incoming = Array.isArray(data.rounds) ? data.rounds : [];
        setRounds((prev) => (append ? [...prev, ...incoming] : incoming));
        setPage(Number(data.page || targetPage));
        setHasMore(!!data.hasMore);
        setTotalRounds(Number(data.totalRounds || 0));
        if (!append && incoming.length > 0) {
          setExpandedRounds(new Set([incoming[0].roundId]));
        }
      } catch (err) {
        setError(err?.message || "Failed to load bet history.");
      } finally {
        setLoading(false);
      }
    },
    [apiBase, playToken]
  );

  useEffect(() => {
    if (historyOpen) {
      loadHistory(1, false);
    }
  }, [historyOpen, loadHistory]);

  if (!historyOpen) return null;

  const toggleRound = (roundId) => {
    setExpandedRounds((prev) => {
      const next = new Set(prev);
      if (next.has(roundId)) next.delete(roundId);
      else next.add(roundId);
      return next;
    });
  };

  return createPortal(
    <div className="fixed inset-0 z-[60]">
      <div
        className="absolute inset-0 bg-black/60"
        onClick={() => setHistoryOpen(false)}
      />

      <div className="absolute inset-0 flex items-end sm:items-center justify-center">
        <div className="w-full max-w-[450px] bg-[#1b1b23] max-h-[85vh] flex flex-col backdrop-blur-sm rounded-t-2xl sm:rounded-2xl shadow-xl border border-white/10">
          {/* Header */}
          <div className="flex justify-between items-center p-4 border-b border-white/10">
            <div>
              <h2 className="text-lg font-bold text-white">Bet History</h2>
              <p className="text-xs text-slate-400">
                Grouped by Round ID {totalRounds > 0 ? `(${totalRounds} rounds)` : ""}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => loadHistory(1, false)}
                disabled={loading}
                className="p-1.5 rounded bg-white/10 hover:bg-white/20 text-white disabled:opacity-50"
                title="Refresh"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
              </button>
              <button
                onClick={() => setHistoryOpen(false)}
                className="px-3 py-1 rounded bg-rose-600/80 hover:bg-rose-600 text-white text-sm"
              >
                ✕ Close
              </button>
            </div>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {error && (
              <div className="p-3 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-200 text-xs">
                {error}
              </div>
            )}

            {!loading && !error && rounds.length === 0 && (
              <div className="py-12 text-center text-sm text-slate-400">
                No bets placed yet.
              </div>
            )}

            {rounds.map((round) => {
              const isExpanded = expandedRounds.has(round.roundId);
              const badgeClass =
                STATUS_BADGE[round.status] || STATUS_BADGE.PENDING;
              const topHex = round.outcome?.top
                ? COLOR_HEX[round.outcome.top] || "#94a3b8"
                : null;
              const bottomHex = round.outcome?.bottom
                ? COLOR_HEX[round.outcome.bottom] || "#94a3b8"
                : null;

              return (
                <div
                  key={round.roundId}
                  className="rounded-xl bg-white/5 border border-white/10 overflow-hidden"
                >
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => toggleRound(round.roundId)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        toggleRound(round.roundId);
                      }
                    }}
                    className="w-full text-left p-3 hover:bg-white/[0.04] transition cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center flex-wrap gap-1.5">
                          <span className="text-[11px] font-semibold text-slate-300">
                            Round ID:
                          </span>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${badgeClass}`}
                          >
                            {round.status}
                          </span>
                        </div>
                        <div
                          className="mt-1 flex items-center gap-1.5 bg-black/30 rounded-md px-2 py-1 border border-white/10"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <span className="font-mono text-[11px] text-white break-all select-all flex-1">
                            {round.roundId}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              copyText(round.roundId, `round:${round.roundId}`);
                            }}
                            className="shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[10px] text-slate-200 transition"
                            title="Copy Round ID"
                          >
                            {copiedId === `round:${round.roundId}` ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-400" />
                                <span className="text-emerald-300">Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        </div>
                        <div className="text-[11px] text-slate-400 mt-1">
                          {formatTime(round.createdAt)} · {round.betCount}{" "}
                          {round.betCount === 1 ? "bet" : "bets"}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {topHex && bottomHex && (
                          <div className="flex items-center gap-1 bg-black/30 px-2 py-1 rounded-lg">
                            <BikiniIcon
                              colorTop={topHex}
                              colorBottom={bottomHex}
                              size={20}
                            />
                            {round.outcome?.number != null && (
                              <span className="text-[11px] font-bold text-slate-200">
                                #{round.outcome.number}
                              </span>
                            )}
                          </div>
                        )}
                        {isExpanded ? (
                          <ChevronUp className="w-4 h-4 text-slate-400" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-slate-400" />
                        )}
                      </div>
                    </div>

                    {/* Totals */}
                    <div className="grid grid-cols-3 gap-2 mt-3 pt-2 border-t border-white/10 text-xs">
                      <div>
                        <div className="text-[10px] text-slate-400">Total Bet</div>
                        <div className="font-semibold text-white">
                          {formatAmount(round.totalStake, symbol)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-400">Total Win</div>
                        <div className="font-semibold text-emerald-300">
                          {formatAmount(round.totalPayout, symbol)}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-[10px] text-slate-400">Net</div>
                        <div
                          className={`font-semibold ${
                            round.totalNet > 0
                              ? "text-emerald-400"
                              : round.totalNet < 0
                                ? "text-rose-400"
                                : "text-slate-300"
                          }`}
                        >
                          {round.totalNet > 0 ? "+" : ""}
                          {formatAmount(round.totalNet, symbol)}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Individual Bets Breakdown */}
                  {isExpanded && (
                    <div className="bg-black/30 border-t border-white/10 px-3 py-2 space-y-1.5">
                      {round.aggregatedTransactionId && (
                        <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-white/5">
                          <span className="text-[10px] font-mono text-slate-400 break-all select-all">
                            Txn: {round.aggregatedTransactionId}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              copyText(
                                round.aggregatedTransactionId,
                                `txn:${round.aggregatedTransactionId}`
                              )
                            }
                            className="shrink-0 p-1 rounded bg-white/10 hover:bg-white/20 text-slate-300"
                            title="Copy Transaction ID"
                          >
                            {copiedId === `txn:${round.aggregatedTransactionId}` ? (
                              <Check className="w-3 h-3 text-emerald-400" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                          </button>
                        </div>
                      )}
                      {round.bets.map((bet, idx) => (
                        <div
                          key={bet.transactionId || `${round.roundId}-${idx}`}
                          className="flex items-center justify-between text-xs py-1"
                        >
                          <div className="min-w-0">
                            <span className="text-slate-200 font-medium">
                              {formatBetLabel(bet.type, bet.selection)}
                            </span>
                            {bet.transactionId && (
                              <div className="text-[10px] font-mono text-slate-500 truncate max-w-[200px]">
                                {bet.transactionId}
                              </div>
                            )}
                          </div>
                          <div className="text-right shrink-0 ml-2">
                            <div className="text-slate-200">
                              Stake: {formatAmount(bet.stake, symbol)}
                            </div>
                            {bet.win !== null ? (
                              <div
                                className={`text-[11px] font-medium ${
                                  bet.win ? "text-emerald-400" : "text-slate-400"
                                }`}
                              >
                                {bet.win
                                  ? `Won ${formatAmount(bet.payout, symbol)}`
                                  : "Lost"}
                              </div>
                            ) : (
                              <div className="text-[11px] text-amber-300">
                                Pending
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            {hasMore && (
              <button
                type="button"
                onClick={() => loadHistory(page + 1, true)}
                disabled={loading}
                className="w-full py-2.5 rounded-lg bg-white/10 hover:bg-white/15 text-white text-xs font-semibold disabled:opacity-50"
              >
                {loading ? "Loading..." : "Load More Rounds"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
