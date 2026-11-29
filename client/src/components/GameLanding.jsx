import { useMemo } from "react";
import { GAME_OPTIONS } from "../utils/games";

export default function GameLanding() {
  const options = useMemo(() => GAME_OPTIONS, []);

  const navigateTo = (url) => {
    if (!url) return;
    try {
      let finalUrl = url;
      const here = new URL(window.location.href);
      const uid = here.searchParams.get("uid");
      const target = new URL(url);
      if (uid && !target.searchParams.get("uid")) {
        target.searchParams.set("uid", uid);
      }
      // Signal target app to skip landing screen if it uses this same repo
      if (!target.searchParams.get("play")) {
        target.searchParams.set("play", "1");
      }
      finalUrl = target.toString();
      window.location.href = finalUrl;
    } catch (e) {
      console.error("[landing] navigation failed", e);
    }
  };

  return (
    <div className="min-h-[100vh] w-full bg-[#0b1220] text-white flex items-center justify-center">
      <div className="w-full max-w-[450px] mx-auto px-3">
        <h1 className="text-center text-2xl font-semibold mb-5">
          Choose a Game
        </h1>

        <div className="flex flex-col gap-3">
          {options.map((g) => (
            <GameOption
              key={g.id}
              game={g}
              onClick={() => g.url && navigateTo(g.url)}
            />
          ))}
        </div>

        {/* <p className="mt-4 text-center text-xs text-white/60">
          Configure game URLs in client/.env if disabled.
        </p> */}
      </div>
    </div>
  );
}

function GameOption({ game, onClick }) {
  const { id, label, url } = game;
  const imgSrc = `/assets/games/${id}.png`;

  return (
    <button
      onClick={onClick}
      disabled={!url}
      className={`group w-full rounded-lg overflow-hidden border transition ${
        url
          ? "border-white/10 hover:border-white/20 hover:shadow-lg hover:shadow-black/30"
          : "border-white/5 opacity-60 cursor-not-allowed"
      }`}
      title={url ? `Play ${label}` : `${label} not configured`}
    >
      <div className="relative h-40 bg-gradient-to-br from-slate-700 to-slate-900">
        {/* Image attempts to load from public/assets/games/<id>.jpg; falls back to gradient */}
        <img
          src={imgSrc}
          alt={label}
          className="absolute  h-auto w-full object-start opacity-90 group-hover:opacity-100"
          onError={(e) => {
            // Hide broken image to show gradient background
            e.currentTarget.style.display = "none";
          }}
          loading="eager"
        />
        <div className="absolute inset-0 bg-black/20" />
        <div className="absolute bottom-0 left-0 right-0 p-3 bg-gradient-to-t from-black/60 to-transparent">
          <div className="text-left text-lg font-semibold">{label}</div>
          {!url && (
            <div className="text-left text-[11px] text-white/70">
              Not configured
            </div>
          )}
        </div>
      </div>
    </button>
  );
}
