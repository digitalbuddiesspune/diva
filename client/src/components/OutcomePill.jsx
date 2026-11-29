import { HEX } from "../utils/constants";
import { textOn } from "../utils/helpers";

export default function OutcomePill({ label, colorName }) {
  const bg = HEX[colorName] || "#1f2937";
  const fg = textOn(bg);
  return (
    <div
      className="px-2 py-1 rounded-md text-xs font-semibold shadow"
      style={{ backgroundColor: bg, color: fg }}
      title={`${label}: ${colorName}`}
    >
      {label}
    </div>
  );
}
