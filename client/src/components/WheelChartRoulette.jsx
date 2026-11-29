// src/components/WheelChartRoulette.jsx
import React from "react";

// European (single-zero) wheel order, clockwise, excluding 0:
const ROULETTE_ORDER = [
  32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16,
  33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
];

// Standard roulette reds:
const RED_SET = new Set([
  1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36,
]);

/**
 * props:
 *  - numberCounts: length-36 array, index 0 => number 1, index 35 => number 36
 *  - size (optional): px, default 300
 */
export default function WheelChartRoulette({ numberCounts, size = 300 }) {
  const counts =
    Array.isArray(numberCounts) && numberCounts.length === 36
      ? numberCounts
      : Array(36).fill(0);

  const total = counts.reduce((a, b) => a + b, 0) || 1;
  const maxCount = Math.max(...counts, 1);

  const W = size;
  const H = size;
  const cx = 0;
  const cy = 0;
  const outerR = size / 2 - 6; // outer ring radius
  const ringR = outerR - 10; // where labels sit
  const barMin = 18; // inner bar radius
  const barMax = ringR - 8; // max radial bar end

  // helpers
  const toRad = (deg) => (deg * Math.PI) / 180;
  const polar = (r, angDeg) => {
    const a = toRad(angDeg - 90);
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  };

  const per = 360 / 36;

  return (
    <svg viewBox={[-W / 2, -H / 2, W, H].join(" ")} width={W} height={H}>
      {/* background */}
      <circle cx={cx} cy={cy} r={outerR + 4} fill="#0f172a" />
      <circle
        cx={cx}
        cy={cy}
        r={outerR + 1}
        fill="#0f172a"
        stroke="#334155"
        strokeWidth="2"
      />

      {/* spokes */}
      {[...Array(36)].map((_, i) => {
        const angle = i * per;
        const [x1, y1] = polar(0, angle);
        const [x2, y2] = polar(outerR, angle);
        return (
          <line
            key={`spoke-${i}`}
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            stroke="#334155"
            strokeWidth="1"
          />
        );
      })}

      {/* numbers + bars in roulette order (clockwise) */}
      {ROULETTE_ORDER.map((num, slotIdx) => {
        const angle = slotIdx * per; // clockwise slots
        const isRed = RED_SET.has(num);
        const count = counts[num - 1];
        const frac = count / maxCount; // 0..1
        const rEnd = barMin + frac * (barMax - barMin);

        // bar line
        const [bx1, by1] = polar(barMin, angle + per / 2);
        const [bx2, by2] = polar(rEnd, angle + per / 2);

        // label position (on ring)
        const [tx, ty] = polar(ringR, angle + per / 2);

        return (
          <g key={num}>
            {/* radial bar */}
            <line
              x1={bx1}
              y1={by1}
              x2={bx2}
              y2={by2}
              stroke={isRed ? "#ef4444" : "#64748b"}
              strokeWidth="6"
              strokeLinecap="round"
              opacity="0.9"
            />
            {/* number text around rim */}
            <text
              x={tx}
              y={ty}
              fontSize="11"
              fontWeight="600"
              fill={isRed ? "#ef4444" : "#e5e7eb"}
              textAnchor="middle"
              dominantBaseline="middle"
            >
              {num}
            </text>
          </g>
        );
      })}

      {/* inner hub */}
      <circle
        cx={cx}
        cy={cy}
        r={barMin - 6}
        fill="#0f172a"
        stroke="#334155"
        strokeWidth="2"
      />
    </svg>
  );
}
