export default function CountdownCircle({ remainingMs, durationMs }) {
  const radius = 20;
  const circumference = 2 * Math.PI * radius;
  const pct = Math.max(0, Math.min(1, remainingMs / durationMs));
  const offset = circumference * (1 - pct);
  const seconds = Math.ceil(remainingMs / 1000);

  let stroke = "#22c55e";
  if (seconds <= 5) stroke = "#ef4444";
  else if (seconds <= 10) stroke = "#f59e0b";

  return (
    <div className="absolute top-3 left-3">
      <svg className="w-12 h-12 transform -rotate-90">
        <circle
          cx="24"
          cy="24"
          r={radius}
          stroke="rgba(255,255,255,0.2)"
          strokeWidth="4"
          fill="none"
        />
        <circle
          cx="24"
          cy="24"
          r={radius}
          stroke={stroke}
          strokeWidth="4"
          fill="none"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          strokeLinecap="round"
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center text-xs font-bold">
        {seconds}
      </div>
    </div>
  );
}
