const env = import.meta.env || {};

// Helper: normalize URL (trim trailing slashes)
const clean = (url) => (url || "").replace(/\/+$/, "");

// Read game URLs from env (optional). If not provided, the entry will be disabled.
const RUNWAY_URL = clean(env.VITE_GAME_RUNWAY_URL || "");
const INDIAN_DIVA_URL = clean(env.VITE_GAME_INDIAN_DIVA_URL || "");
const OCTAGON_URL = clean(env.VITE_GAME_OCTAGON_URL || "");

export const GAME_OPTIONS = [
  { id: "runway", label: "Runway", url: RUNWAY_URL },
  { id: "indian-diva", label: "Indian Diva", url: INDIAN_DIVA_URL },
  { id: "octagon", label: "Octagon", url: OCTAGON_URL },
];

export function detectCurrentGame() {
  // Try to determine current game based on env URLs matching current location host
  try {
    const here = window.location.href;
    const currentHost = new URL(here).host;
    for (const g of GAME_OPTIONS) {
      if (!g.url) continue;
      try {
        const host = new URL(g.url).host;
        if (host === currentHost) return g.id;
      } catch {}
    }
  } catch {}
  return null;
}

