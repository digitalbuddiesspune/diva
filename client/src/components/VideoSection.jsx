import VideoHost from "./VideoHost";
import OutcomePill from "./OutcomePill";
import CountdownCircle from "./CountdownCircle";
import WalletPill from "./WalletPill";
import { summarizeBetsAgainstOutcome } from "../utils/resolveBet";
import { exitGame, getCurrencySymbol } from "../utils/helpers";
// import { useBackgroundAudio } from "../hooks/useBackgroundAudio";
import { History, Home, Volume2, VolumeX } from "lucide-react"; // or any icon lib
import { useBackgroundAudio } from "../hooks/useBackgroundAudio";
import { useEffect, useState } from "react";

export default function VideoSection({
  socket,
  headlineOutcome,
  hasPlacedThisRound,
  placedTotalThisRound,
  round,
  remainingMs,
  lastSettlement,
  showHeadlineHeader,
  acceptedBets,
  payouts,
  wallet,
  betPlacedJustNow,
  currency = "INR",
  username = "",
  closeUrl = "",
  onOpenHistory,
}) {
  const outcomeTop = headlineOutcome?.outcome?.top;
  const outcomeBottom = headlineOutcome?.outcome?.bottom;
  const { playing, toggle, ensurePlay } = useBackgroundAudio(
    "/assets/audioSong.mp3"
  );
  const [showResult, setShowResult] = useState(false);
  const prediction =
    outcomeTop && outcomeBottom && acceptedBets?.length
      ? summarizeBetsAgainstOutcome(
          acceptedBets,
          outcomeTop,
          outcomeBottom,
          payouts
        )
      : null;

  useEffect(() => {
    const handler = () => {
      ensurePlay();
      window.removeEventListener("click", handler);
    };
    window.addEventListener("click", handler);
    return () => window.removeEventListener("click", handler);
  }, [ensurePlay]);

  useEffect(() => {
    if (lastSettlement || (showHeadlineHeader && prediction)) {
      const t = setTimeout(() => setShowResult(true), 3000);
      return () => clearTimeout(t);
    } else {
      setShowResult(false);
    }
  }, [lastSettlement, showHeadlineHeader, prediction]);

  return (
    <div className="flex justify-center absolute top-0 left-1/2 -translate-x-1/2 w-full h-full">
      <div className="max-w-[450px] w-full lg:px-3 relative">
        <div className="overflow-hidden bg-black/60 relative">
          <VideoHost socket={socket} />

          {/* {!hasPlacedThisRound && headlineOutcome?.outcome ? (
            <div className="absolute top-3 right-3 flex gap-2">
              <OutcomePill
                label="Top"
                colorName={headlineOutcome.outcome.top}
              />
              <OutcomePill
                label="Bottom"
                colorName={headlineOutcome.outcome.bottom}
              />
            </div>
          ) :  */}
          {/* Placed pill now shows under Game Switcher button */}

          {round && (
            <CountdownCircle
              remainingMs={remainingMs}
              durationMs={round?.lockAt - round?.startAt || 25000}
            />
          )}
          <button
            onClick={toggle}
            className="absolute top-[4.3rem] left-[1.2rem] p-2 rounded-full bg-black/40 hover:bg-black/60 transition"
            title={playing ? "Mute" : "Unmute"}
          >
            {playing ? (
              <Volume2 className="w-5 h-5 text-white" />
            ) : (
              <VolumeX className="w-5 h-5 text-white" />
            )}
          </button>
          {closeUrl && (
            <button
              onClick={() => exitGame(closeUrl)}
              className="absolute top-[7.2rem] left-[1.2rem] p-2 rounded-full bg-black/40 hover:bg-black/60 transition"
              title="Return to Lobby"
            >
              <Home className="w-5 h-5 text-white" />
            </button>
          )}
          {onOpenHistory && (
            <button
              onClick={onOpenHistory}
              className={`absolute ${
                closeUrl ? "top-[10.1rem]" : "top-[7.2rem]"
              } left-[1.2rem] p-2 rounded-full bg-black/40 hover:bg-black/60 transition`}
              title="Bet History"
            >
              <History className="w-5 h-5 text-white" />
            </button>
          )}
          {/* <button
        onClick={toggle}
        className="mt-2 p-2 rounded-full bg-black/40 hover:bg-black/60"
      >
        {playing ? "🔊" : "🔇"}
      </button> */}
          {hasPlacedThisRound && (
            <div className="absolute right-3 top-[1.5rem] px-3 py-1 rounded-md text-xs font-bold bg-white/90 text-[#0b1220] shadow">
              Placed: {getCurrencySymbol(currency)}
              {Number(placedTotalThisRound || 0).toLocaleString()}
            </div>
          )}

          {typeof wallet === "number" && (
            <WalletPill
              amount={wallet}
              currency={currency}
              username={username}
            />
          )}
        </div>

        {/* Settlement Overlay OR headline win/loss preview */}
        {(lastSettlement || (showHeadlineHeader && prediction)) &&
          showResult && (
            (() => {
              const payout = lastSettlement
                ? Number(lastSettlement?.totals?.payout || 0)
                : Number(prediction?.payout || 0);
              const shown = payout.toFixed(2);
              return (
                <div
                  className={`absolute top-4 left-1/2 -translate-x-1/2 px-4 py-2 rounded-lg font-bold text-sm bg-emerald-500/80 text-black`}
                >
                  {`You Won ${getCurrencySymbol(currency)}${shown}`}
                </div>
              );
            })()
          )}

        {/* Bet placed success pill (same style, auto-hidden by parent after 2s) */}
        {betPlacedJustNow && (
          <div className="absolute top-4 left-1/2 -translate-x-1/2 px-4 py-2 rounded-lg font-bold text-sm bg-emerald-500/80 text-black">
            Bet Placed Succesfully
          </div>
        )}
      </div>
    </div>
  );
}
