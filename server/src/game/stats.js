// src/game/stats.js
import { COLORS } from "../config/constants.js";

const MAX_HISTORY = 100;

export let history = []; // last outcomes {top, bottom, number}

export let stats = {
  same: 0,
  different: 0,
  odd: 0,
  even: 0,
  big: 0,
  small: 0,
  topColors: {},
  bottomColors: {},
  numberCounts: Array(36).fill(0),
};

export function resetStats() {
  stats = {
    same: 0,
    different: 0,
    odd: 0,
    even: 0,
    big: 0,
    small: 0,
    topColors: Object.fromEntries(COLORS.map((c) => [c, 0])),
    bottomColors: Object.fromEntries(COLORS.map((c) => [c, 0])),
    numberCounts: Array(36).fill(0),
  };
}

export function updateStats(outcome) {
  history.push(outcome);
  if (history.length > MAX_HISTORY) history.shift();

  resetStats();
  for (const o of history) {
    const n = o.number;
    if (o.top === o.bottom) stats.same++;
    else stats.different++;
    if (n % 2 === 0) stats.even++;
    else stats.odd++;
    if (n <= 18) stats.small++;
    else stats.big++;
    stats.topColors[o.top]++;
    stats.bottomColors[o.bottom]++;
    stats.numberCounts[n - 1]++;
  }
}
