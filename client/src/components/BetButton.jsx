import ColorImage from "./ColorImage";
import Chip from "./Chip";
import { HEX } from "../utils/constants";

export default function BetButton({
  label,
  type,
  color,
  onClick,
  disabled,
  payout,
  placementsForThis = [],
}) {
  const position = type === "top" ? "Top" : "Bottom";
  const colorName = Object.keys(HEX).find((k) => HEX[k] === color);
  const total = placementsForThis.reduce(
    (sum, p) => sum + Number(p.amount || 0),
    0
  );

  return (
    <div className="relative">
      <button
        onClick={onClick}
        disabled={disabled}
        className="rounded-lg py-2 flex flex-col items-center justify-center text-[11px] font-semibold capitalize ring-1 ring-white/15 disabled:opacity-40 w-full"
      >
        <ColorImage color={colorName} position={position} size={40} />
        {payout && (
          <span className="mt-[0.2rem] text-[10px] text-white">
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
