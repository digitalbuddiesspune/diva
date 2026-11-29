import Chip from "./Chip";

export default function PlainTile({
  label,
  onClick,
  disabled,
  payout,
  placementsForThis = [],
}) {
  const total = placementsForThis.reduce(
    (sum, p) => sum + Number(p.amount || 0),
    0
  );
  return (
    <div className="relative">
      <button
        onClick={onClick}
        disabled={disabled}
        className="
          rounded-lg font-bold p-[0.7rem] text-left text-[12px]
          flex items-center justify-between
          bg-white/8 ring-1 ring-white/15 hover:bg-white/15 disabled:opacity-50
          w-full
          backdrop-blur-md supports-[backdrop-filter]:backdrop-blur-2xl
        "
      >
        {label}
        {payout && (
          <span className="float-right font-bold text-[0.8rem] text-white">
            {payout.toFixed(2)}×
          </span>
        )}
      </button>

      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
        {total > 0 && <Chip value={total} />}
      </div>
    </div>
  );
}
