// src/game/resolveBet.js
import {
  PAYOUTS,
  isBase,
  isDerived,
  pairToNumber,
} from "../config/constants.js";

// House math — resolve a single bet
export function resolveBet(bet, top, bottom) {
  const { type, selection, stake } = bet;
  if (!(stake > 0)) return { win: false, payout: 0, reason: "invalid stake" };

  const num = pairToNumber(top, bottom);

  switch (type) {
    case "pair": {
      if (!selection)
        return { win: false, payout: 0, reason: "missing selection" };
      const win = top === selection && bottom === selection;
      const mult = PAYOUTS.pairSpecific;
      return { win, payout: +(win ? stake * mult : 0).toFixed(2) };
    }
    case "top": {
      if (!selection)
        return { win: false, payout: 0, reason: "missing selection" };
      const win = top === selection;
      const mult = PAYOUTS.topColor;
      return { win, payout: +(win ? stake * mult : 0).toFixed(2) };
    }
    case "bottom": {
      if (!selection)
        return { win: false, payout: 0, reason: "missing selection" };
      const win = bottom === selection;
      const mult = PAYOUTS.bottomColor;
      return { win, payout: +(win ? stake * mult : 0).toFixed(2) };
    }
    case "same": {
      const win = top === bottom;
      const mult = PAYOUTS.sameAny;
      return { win, payout: +(win ? stake * mult : 0).toFixed(2) };
    }
    case "different":
    case "differentPairs": {
      const win = top !== bottom;
      const mult = PAYOUTS.different;
      return { win, payout: +(win ? stake * mult : 0).toFixed(2) };
    }
    case "baseTop": {
      const win = isBase(top);
      const mult = PAYOUTS.topGroup;
      return { win, payout: +(win ? stake * mult : 0).toFixed(2) };
    }
    case "derivedTop": {
      const win = isDerived(top);
      const mult = PAYOUTS.topGroup;
      return { win, payout: +(win ? stake * mult : 0).toFixed(2) };
    }
    case "baseBottom": {
      const win = isBase(bottom);
      const mult = PAYOUTS.bottomGroup;
      return { win, payout: +(win ? stake * mult : 0).toFixed(2) };
    }
    case "derivedBottom": {
      const win = isDerived(bottom);
      const mult = PAYOUTS.bottomGroup;
      return { win, payout: +(win ? stake * mult : 0).toFixed(2) };
    }
    case "number": {
      const n = Number(selection);
      if (!Number.isInteger(n) || n < 1 || n > 36)
        return { win: false, payout: 0, reason: "invalid number" };
      const win = n === num;
      const mult = PAYOUTS.numberExact;
      return { win, payout: +(win ? stake * mult : 0).toFixed(2) };
    }
    case "big": {
      const win = num >= 19 && num <= 36;
      const mult = PAYOUTS.halfEvenOdd;
      return { win, payout: +(win ? stake * mult : 0).toFixed(2) };
    }
    case "small": {
      const win = num >= 1 && num <= 18;
      const mult = PAYOUTS.halfEvenOdd;
      return { win, payout: +(win ? stake * mult : 0).toFixed(2) };
    }
    case "odd": {
      const win = num % 2 === 1;
      const mult = PAYOUTS.halfEvenOdd;
      return { win, payout: +(win ? stake * mult : 0).toFixed(2) };
    }
    case "even": {
      const win = num % 2 === 0;
      const mult = PAYOUTS.halfEvenOdd;
      return { win, payout: +(win ? stake * mult : 0).toFixed(2) };
    }
    default:
      return { win: false, payout: 0, reason: "unknown bet type" };
  }
}
