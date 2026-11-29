import { fmtChip } from "../utils/formatters";

export default function Chip({ value, size = 22 }) {
  return (
    <div
      className="rounded-full font-extrabold text-[10px] flex items-center justify-center shadow-md"
      style={{
        width: size,
        height: size,
        background:
          "radial-gradient(circle at 30% 30%, #fff 0 16%, #ffd95e 16% 22%, #f4c430 22% 100%)",
        color: "#111827",
        border: "2px solid rgba(0,0,0,0.25)",
      }}
      title={String(value)}
    >
      {fmtChip(value)}
    </div>
  );
}
