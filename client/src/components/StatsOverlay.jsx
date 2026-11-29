import { createPortal } from "react-dom";
import WheelChartRoulette from "./WheelChartRoulette";
import { BraIcon, PantyIcon } from "./Icons";
import { ALL_COLORS, COLOR_HEX } from "../utils/constants";

export default function StatsOverlay({
  stats,
  history,
  statsOpen,
  setStatsOpen,
}) {
  if (!stats || !statsOpen) return null;

  return createPortal(
    <div className="fixed inset-0 z-[60]">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/60"
        onClick={() => setStatsOpen(false)}
      />

      {/* Centered panel (bottom on mobile, centered on wider screens) */}
      <div className="absolute inset-0 flex items-end sm:items-center justify-center">
        <div className="w-full max-w-[450px] bg-[#1b1b23] max-h-[85vh] overflow-y-auto backdrop-blur-sm rounded-t-2xl sm:rounded-2xl shadow-xl">
          <div className="w-full p-4">
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-lg font-bold text-white">
                Game Stats (Last {history.length} rounds)
              </h2>
              <button
                onClick={() => setStatsOpen(false)}
                className="px-3 py-1 rounded bg-rose-600/80 hover:bg-rose-600 text-white text-sm"
              >
                ✕ Close
              </button>
            </div>

            <div className="flex items-center justify-center p-[2rem]">
              <WheelChartRoulette
                numberCounts={stats.numberCounts}
                size={250}
              />
            </div>

            <div className="flex items-center justify-between w-full gap-[1rem]">
              {/* Same / Different */}
              <div className="flex flex-col items-center w-full text-white">
                <div className="flex w-full justify-between text-xs mb-1">
                  <span>
                    {((stats.same / history.length) * 100).toFixed(0)}%
                  </span>
                  <span>
                    {((stats.different / history.length) * 100).toFixed(0)}%
                  </span>
                </div>
                <div className="h-[1.2rem] w-full bg-slate-700 rounded-sm flex overflow-hidden">
                  <div
                    className="h-full flex items-center justify-center bg-blue-400"
                    style={{ width: `${(stats.same / history.length) * 100}%` }}
                  >
                    S
                  </div>
                  <div
                    className="h-full flex items-center justify-center bg-green-400"
                    style={{
                      width: `${(stats.different / history.length) * 100}%`,
                    }}
                  >
                    D
                  </div>
                </div>
              </div>

              {/* Odd / Even */}
              <div className="flex flex-col items-center w-full text-white">
                <div className="flex w-full justify-between text-xs mb-1">
                  <span>
                    {((stats.odd / history.length) * 100).toFixed(0)}%
                  </span>
                  <span>
                    {((stats.even / history.length) * 100).toFixed(0)}%
                  </span>
                </div>
                <div className="h-[1.2rem] w-full bg-slate-700 rounded-sm flex overflow-hidden">
                  <div
                    className="h-full flex items-center justify-center bg-rose-400"
                    style={{ width: `${(stats.odd / history.length) * 100}%` }}
                  >
                    O
                  </div>
                  <div
                    className="h-full flex items-center justify-center bg-blue-400"
                    style={{ width: `${(stats.even / history.length) * 100}%` }}
                  >
                    E
                  </div>
                </div>
              </div>

              {/* Big / Small */}
              <div className="flex flex-col items-center w-full text-white">
                <div className="flex w-full justify-between text-xs mb-1">
                  <span>
                    {((stats.big / history.length) * 100).toFixed(0)}%
                  </span>
                  <span>
                    {((stats.small / history.length) * 100).toFixed(0)}%
                  </span>
                </div>
                <div className="h-[1.2rem] w-full bg-slate-700 rounded-sm flex overflow-hidden">
                  <div
                    className="h-full flex items-center justify-center bg-purple-400"
                    style={{ width: `${(stats.big / history.length) * 100}%` }}
                  >
                    B
                  </div>
                  <div
                    className="h-full flex items-center justify-center bg-amber-400"
                    style={{
                      width: `${(stats.small / history.length) * 100}%`,
                    }}
                  >
                    S
                  </div>
                </div>
              </div>
            </div>

            {/* Top Colors */}
            <div className="mt-[1.5rem]">
              <div className="flex mt-[1rem] items-start gap-[0.5rem] justify-between w-full">
                <BraIcon color={"white"} size={40} />
                <div className="flex flex-col mt-[0.3rem] w-full">
                  <div className="h-[1.2rem] w-full bg-slate-700/60 rounded overflow-hidden flex">
                    {ALL_COLORS.map((c) => (
                      <div
                        key={`top-bar-${c}`}
                        className="h-full flex-1"
                        style={{ backgroundColor: COLOR_HEX[c] }}
                        title={c}
                      />
                    ))}
                  </div>
                  <div className="mt-2 grid grid-cols-6 gap-2 text-[11px] text-slate-400">
                    {ALL_COLORS.map((c) => {
                      const v = stats?.topColors?.[c] ?? 0;
                      const pct = history.length
                        ? (v / history.length) * 100
                        : 0;
                      return (
                        <div key={`top-label-${c}`} className="text-center">
                          {pct.toFixed(1)}%
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            {/* Bottom Colors */}
            <div className="mt-6">
              <div className="flex mt-[1rem] items-start gap-[0.5rem] justify-between w-full">
                <PantyIcon color={"white"} size={40} />
                <div className="flex flex-col mt-[0.3rem] w-full">
                  <div className="h-[1.2rem] w-full bg-slate-700/60 rounded overflow-hidden flex">
                    {ALL_COLORS.map((c) => (
                      <div
                        key={`bottom-bar-${c}`}
                        className="h-full flex-1"
                        style={{ backgroundColor: COLOR_HEX[c] }}
                        title={c}
                      />
                    ))}
                  </div>
                  <div className="mt-2 grid grid-cols-6 gap-2 text-[11px] text-slate-400">
                    {ALL_COLORS.map((c) => {
                      const v = stats?.bottomColors?.[c] ?? 0;
                      const pct = history.length
                        ? (v / history.length) * 100
                        : 0;
                      return (
                        <div key={`bottom-label-${c}`} className="text-center">
                          {pct.toFixed(1)}%
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
