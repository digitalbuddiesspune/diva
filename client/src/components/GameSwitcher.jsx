import { useEffect, useMemo, useRef, useState } from "react";
import { GAME_OPTIONS, detectCurrentGame } from "../utils/games";

export default function GameSwitcher({
  hasPlacedThisRound,
  placedTotalThisRound,
  onOpen,
  onClose,
}) {
  // Drawer visibility (mounted) and open (translate in)
  const [drawerVisible, setDrawerVisible] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const panelRef = useRef(null);

  // Determine current selection based on env-host match
  const currentId = useMemo(() => detectCurrentGame(), []);

  useEffect(() => {
    if (!drawerVisible) return;
    const onKey = (e) => {
      if (e.key === "Escape") startClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [drawerVisible]);

  const startOpen = () => {
    setDrawerVisible(true);
    requestAnimationFrame(() => setDrawerOpen(true));
    try {
      onOpen && onOpen();
    } catch {}
  };

  const startClose = () => {
    setDrawerOpen(false);
  };

  const onPanelTransitionEnd = (e) => {
    if (e.propertyName !== "transform") return;
    if (!drawerOpen) {
      setDrawerVisible(false);
      try {
        onClose && onClose();
      } catch {}
    }
  };

  const navigateTo = (url) => {
    if (!url) return;
    try {
      // Preserve ?uid=... if present
      let finalUrl = url;
      try {
        const hereParams = new URLSearchParams(window.location.search);
        const uid = hereParams.get("uid");
        const u = new URL(url);
        if (uid && !u.searchParams.get("uid")) {
          u.searchParams.set("uid", uid);
        }
        // Ensure skipping landing on target
        if (!u.searchParams.get("play")) {
          u.searchParams.set("play", "1");
        }
        finalUrl = u.toString();
      } catch {}
      window.location.href = finalUrl; // Works in same tab or iframe context
    } catch (e) {
      console.error("Failed to navigate to", url, e);
    }
  };

  return (
    <>
      {/* Trigger and placed amount stack on right */}
      <div className="absolute right-3 top-[1.5rem] flex flex-col items-end gap-2">
        <button
          onClick={startOpen}
          className="text-[11px] font-semibold bg-white/30 text-[#0b1220] shadow rounded-md px-2 py-1 hover:bg-white/40"
          title="Switch game"
        >
          {currentId
            ? GAME_OPTIONS.find((g) => g.id === currentId)?.label ||
              "Switch Game"
            : "Switch Game"}
        </button>

        {hasPlacedThisRound ? (
          <div className="px-3 py-1 rounded-md text-xs font-bold bg-white/90 text-[#0b1220] shadow">
            Placed: ₹{Number(placedTotalThisRound || 0).toLocaleString()}
          </div>
        ) : null}
      </div>

      {/* Drawer overlay */}
      {drawerVisible && (
        <>
          {/* Mobile/tablet: full-screen overlay */}
          <div className="fixed inset-0 z-[100] lg:hidden">
            <div
              className="absolute inset-0 bg-black/50"
              onClick={startClose}
            />
            <div
              ref={panelRef}
              onTransitionEnd={onPanelTransitionEnd}
              className={`absolute top-0 right-0 h-full w-72 bg-[#111827] border-l border-white/10 shadow-xl transform transition-transform duration-300 ease-out ${
                drawerOpen ? "translate-x-0" : "translate-x-full"
              }`}
            >
              {/* content */}
              <SwitcherContent
                onClose={startClose}
                currentId={currentId}
                navigateTo={navigateTo}
              />
            </div>
          </div>

          {/* Desktop: container-bound overlay (relative to video container) */}
          <div className="hidden lg:block absolute inset-0 z-[100]">
            {/* Backdrop limited to container */}
            <div
              className="absolute inset-0 bg-black/40"
              onClick={startClose}
            />
            {/* Panel anchored to container's right edge */}
            <div
              ref={panelRef}
              onTransitionEnd={onPanelTransitionEnd}
              className={`absolute top-0 right-0 h-full w-72 bg-[#111827] border-l border-white/10 shadow-xl transform transition-transform duration-300 ease-out ${
                drawerOpen ? "translate-x-0" : "translate-x-full"
              }`}
            >
              <SwitcherContent
                onClose={startClose}
                currentId={currentId}
                navigateTo={navigateTo}
              />
            </div>
          </div>
        </>
      )}
    </>
  );
}

function SwitcherContent({ onClose, currentId, navigateTo }) {
  return (
    <>
      <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
        <div className="text-white font-semibold">Choose Game</div>
        <button
          onClick={onClose}
          className="text-white/70 hover:text-white"
          aria-label="Close"
        >
          ✕
        </button>
      </div>

      <div className="p-2">
        {GAME_OPTIONS.map((g) => {
          const configured = !!g.url;
          let subtitle = "";
          try {
            subtitle = configured ? new URL(g.url).host : "";
          } catch {}
          const isCurrent = currentId === g.id && configured;
          return (
            <button
              key={g.id}
              onClick={() => configured && navigateTo(g.url)}
              className={`w-full text-left flex items-center gap-3 px-3 py-3 rounded-md mb-2 border ${
                isCurrent
                  ? "bg-emerald-500/20 border-emerald-500/40"
                  : "bg-white/5 border-white/10 hover:bg-white/10"
              } ${configured ? "" : "opacity-50 cursor-not-allowed"}`}
              disabled={!configured}
            >
              <div className="flex items-center justify-center h-8 w-8 rounded-full bg-white/80 text-[#0b1220] font-bold">
                {g.label?.[0] || "?"}
              </div>
              <div className="flex-1">
                <div className="text-white font-medium text-sm">{g.label}</div>
                {/* <div className="text-[11px] text-white/60">
                  {configured ? subtitle : "Not configured (set in .env)"}
                </div> */}
              </div>
              {isCurrent && (
                <span className="text-[11px] text-emerald-400 font-semibold">
                  Current
                </span>
              )}
            </button>
          );
        })}

        {/* <div className="mt-4 text-[11px] text-white/50 px-3">
          Configure game URLs via env:
          <div className="mt-1 font-mono">
            VITE_GAME_RUNWAY_URL, VITE_GAME_INDIAN_DIVA_URL,
            VITE_GAME_OCTAGON_URL
          </div>
        </div> */}
      </div>
    </>
  );
}
