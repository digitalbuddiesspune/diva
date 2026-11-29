import { getCurrencySymbol } from "../utils/helpers";

export default function WalletPill({ amount, currency = "INR", username = "" }) {
  const display = typeof amount === "number" ? amount.toLocaleString() : "-";
  const symbol = getCurrencySymbol(currency);
  return (
    <div className="absolute px-[1rem] py-[0.8rem] top-3 left-16 flex flex-col items-start gap-1">
      <div className="px-3 py-1 rounded-md text-xs font-bold bg-white/30 text-[#0b1220] shadow min-w-[80px] text-center">
        {symbol}
        {display}
      </div>
      {username && (
        <div className="px-2 py-0.5 rounded text-[10px] font-medium bg-black/50 text-white/90 max-w-[140px] truncate">
          {username}
        </div>
      )}
    </div>
  );
}
