import BetButton from "./BetButton";
import { HEX } from "../utils/constants";

export default function BetGroup({
  title,
  type,
  colors,
  bettingOpen,
  payout,
  placements,
  addPlacement,
}) {
  return (
    <div>
      <div className="grid grid-cols-6 gap-2  backdrop-blur-2xl">
        {colors.map((c) => {
          const spots = placements.filter(
            (p) => p.type === type && p.selection === c
          );
          return (
            <BetButton
              key={`${type}-${c}`}
              type={type}
              label={c}
              color={HEX[c]}
              onClick={() => addPlacement(type, c)}
              disabled={!bettingOpen}
              payout={payout}
              placementsForThis={spots}
            />
          );
        })}
      </div>
    </div>
  );
}
