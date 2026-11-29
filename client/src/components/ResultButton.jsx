import ColorImage from "./ColorImage";

export default function ResultButton({ top, bottom }) {
  if (!top || !bottom) return null;
  return (
    <button
      className="flex flex-col items-center gap-[1rem] bg-black/30 backdrop-blur-2xl rounded-md ring-1 ring-white/20 px-2 py-1 text-xs shadow hover:bg-black/70"
      title={`Result → top:${top}, bottom:${bottom}`}
    >
      <ColorImage color={top} position="Top" size={60} />
      <ColorImage color={bottom} position="Bottom" size={60} />
    </button>
  );
}
