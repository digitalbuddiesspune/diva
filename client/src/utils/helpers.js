export const textOn = (bg) => {
  try {
    const h = bg.replace("#", "");
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 160 ? "#0b1220" : "#ffffff";
  } catch {
    return "#0b1220";
  }
};

export function toServerBet(type, stake, selection = null) {
  return { type, selection, stake: +stake.toFixed(2) };
}

export const capitalize = (str) => str.charAt(0).toUpperCase() + str.slice(1);

const CURRENCY_SYMBOLS = {
  INR: "₹",
  USD: "$",
  EUR: "€",
  GBP: "£",
  BDT: "৳",
  NPR: "₨",
  PKR: "₨",
};

export const getCurrencySymbol = (currencyCode = "INR") => {
  const code = String(currencyCode || "INR").trim().toUpperCase();
  return CURRENCY_SYMBOLS[code] || `${code} `;
};

export function exitGame(closeUrl) {
  if (!closeUrl) return window.close();
  try {
    (window.top || window).location.href = closeUrl;
  } catch {
    window.location.href = closeUrl;
  }
}

// currency helpers
export const currencySymbol = (cfg) => cfg?.currency?.symbol ?? "₹";

export const formatMoney = (amount, cfg) => {
  const n = Number(amount || 0);
  const sym = currencySymbol(cfg);
  // Indian digit grouping (12,34,567)
  return `${sym}${n.toLocaleString("en-IN", {
    minimumFractionDigits: n % 1 ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
};

export const formatInrCompact = (n) => {
  if (n >= 1_00_00_000)
    return `${+(n / 1_00_00_000).toFixed(1)}Cr`.replace(".0", ""); // crore
  if (n >= 1_00_000) return `${+(n / 1_00_000).toFixed(1)}L`.replace(".0", ""); // lakh
  return `${n}`;
};
