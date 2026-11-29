export default function WalletPill({ amount }) {
  const display = typeof amount === "number" ? amount.toLocaleString() : "-";
  return (
    <div className="absolute px-[1rem] py-[0.8rem] top-3 left-16">
      <div className="px-3 py-1 rounded-md text-xs font-bold bg-white/30 text-[#0b1220] shadow min-w-[80px] text-center">
        ₹{display}
      </div>
    </div>
  );
}
