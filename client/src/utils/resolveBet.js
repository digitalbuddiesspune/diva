import { COLORS, BASE_COLORS, DERIVED_COLORS } from "./constants";

function pairToNumber(top, bottom) {
  const i = COLORS.indexOf(top);
  const j = COLORS.indexOf(bottom);
  if (i < 0 || j < 0) return null;
  const N = COLORS.length;
  return i * N + j + 1; // 1..36
}

const isBase = (c) => BASE_COLORS.includes(c);
const isDerived = (c) => DERIVED_COLORS.includes(c);

// Predict payout for a single bet using server-provided payouts
export function resolveBetClient(bet, top, bottom, payouts) {
  const { type, selection, stake } = bet || {};
  const amt = Number(stake);
  if (!(amt > 0)) return { win: false, payout: 0 };

  const num = pairToNumber(top, bottom);

  switch (type) {
    case "pair": {
      if (!selection) return { win: false, payout: 0 };
      const win = top === selection && bottom === selection;
      const mult = payouts?.pairSpecific || 0;
      return { win, payout: +(win ? amt * mult : 0).toFixed(2) };
    }
    case "top": {
      if (!selection) return { win: false, payout: 0 };
      const win = top === selection;
      const mult = payouts?.topColor || 0;
      return { win, payout: +(win ? amt * mult : 0).toFixed(2) };
    }
    case "bottom": {
      if (!selection) return { win: false, payout: 0 };
      const win = bottom === selection;
      const mult = payouts?.bottomColor || 0;
      return { win, payout: +(win ? amt * mult : 0).toFixed(2) };
    }
    case "same": {
      const win = top === bottom;
      const mult = payouts?.sameAny || 0;
      return { win, payout: +(win ? amt * mult : 0).toFixed(2) };
    }
    case "different":
    case "differentPairs": {
      const win = top !== bottom;
      const mult = payouts?.different || 0;
      return { win, payout: +(win ? amt * mult : 0).toFixed(2) };
    }
    case "baseTop": {
      const win = isBase(top);
      const mult = payouts?.topGroup || 0;
      return { win, payout: +(win ? amt * mult : 0).toFixed(2) };
    }
    case "derivedTop": {
      const win = isDerived(top);
      const mult = payouts?.topGroup || 0;
      return { win, payout: +(win ? amt * mult : 0).toFixed(2) };
    }
    case "baseBottom": {
      const win = isBase(bottom);
      const mult = payouts?.bottomGroup || 0;
      return { win, payout: +(win ? amt * mult : 0).toFixed(2) };
    }
    case "derivedBottom": {
      const win = isDerived(bottom);
      const mult = payouts?.bottomGroup || 0;
      return { win, payout: +(win ? amt * mult : 0).toFixed(2) };
    }
    case "number": {
      const n = Number(selection);
      const win = Number.isInteger(n) && n >= 1 && n <= 36 && n === num;
      const mult = payouts?.numberExact || 0;
      return { win, payout: +(win ? amt * mult : 0).toFixed(2) };
    }
    case "big": {
      const win = num >= 19 && num <= 36;
      const mult = payouts?.halfEvenOdd || 0;
      return { win, payout: +(win ? amt * mult : 0).toFixed(2) };
    }
    case "small": {
      const win = num >= 1 && num <= 18;
      const mult = payouts?.halfEvenOdd || 0;
      return { win, payout: +(win ? amt * mult : 0).toFixed(2) };
    }
    case "odd": {
      const win = num % 2 === 1;
      const mult = payouts?.halfEvenOdd || 0;
      return { win, payout: +(win ? amt * mult : 0).toFixed(2) };
    }
    case "even": {
      const win = num % 2 === 0;
      const mult = payouts?.halfEvenOdd || 0;
      return { win, payout: +(win ? amt * mult : 0).toFixed(2) };
    }
    default:
      return { win: false, payout: 0 };
  }
}

export function summarizeBetsAgainstOutcome(bets, top, bottom, payouts) {
  if (!Array.isArray(bets) || !bets.length) return { stake: 0, payout: 0, net: 0 };
  let stake = 0;
  let payout = 0;
  for (const b of bets) {
    stake += Number(b.stake || 0);
    const r = resolveBetClient(b, top, bottom, payouts);
    payout += Number(r.payout || 0);
  }
  return { stake: +stake.toFixed(2), payout: +payout.toFixed(2), net: +(payout - stake).toFixed(2) };
}

