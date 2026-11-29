export const fmtChip = (n) => {
  if (n >= 1_000_000)
    return `${(n / 1_000_000).toString().replace(/\.0$/, "")}M`;
  if (n >= 1_000) return `${(n / 1_000).toString().replace(/\.0$/, "")}K`;
  return `${n}`;
};

export function fmtMult(n) {
  const v = Number(n);
  return Number.isFinite(v) ? `${v.toFixed(3)}×` : "—";
}
