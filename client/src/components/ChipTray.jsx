import { CHIP_DEFS, chipSrc } from "../utils/constants";
import { useRef, useEffect } from "react";

export default function ChipTray({
  open,
  setOpen,
  selectedChip,
  setSelectedChip,
  bettingOpen, // kept for parity with your props (not used in rendering)
  canPlaceBets, // used for Bet button disabled state
  hasPlacements,
  onUndo,
  onClear,
  onBet,
}) {
  const scrollRef = useRef(null);

  // ---- Mouse drag-to-scroll (desktop) ----
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    let isDown = false;
    let startX = 0;
    let scrollLeft = 0;

    const onMouseDown = (e) => {
      isDown = true;
      el.classList.add("dragging"); // for cursor style
      startX = e.pageX - el.offsetLeft;
      scrollLeft = el.scrollLeft;
    };
    const onMouseLeave = () => {
      isDown = false;
      el.classList.remove("dragging");
    };
    const onMouseUp = () => {
      isDown = false;
      el.classList.remove("dragging");
    };
    const onMouseMove = (e) => {
      if (!isDown) return;
      e.preventDefault();
      const x = e.pageX - el.offsetLeft;
      const walk = x - startX; // pixels moved
      el.scrollLeft = scrollLeft - walk;
    };

    el.addEventListener("mousedown", onMouseDown);
    el.addEventListener("mouseleave", onMouseLeave);
    el.addEventListener("mouseup", onMouseUp);
    el.addEventListener("mousemove", onMouseMove);

    return () => {
      el.removeEventListener("mousedown", onMouseDown);
      el.removeEventListener("mouseleave", onMouseLeave);
      el.removeEventListener("mouseup", onMouseUp);
      el.removeEventListener("mousemove", onMouseMove);
    };
  }, []);
  return (
    <div className="px-1 pb-10">
      {/* Tray header / toggle */}
      <div className="flex items-center justify-between mb-2">
        <button
          onClick={() => setOpen(!open)}
          className="inline-flex items-center gap-2 text-xs text-slate-200 bg-white/10 hover:bg-white/15 px-3 py-1 rounded"
        >
          {open ? "▼" : "▲"} Chips
        </button>

        {/* Right-side controls remain visible even when collapsed */}
        <div className="flex items-center gap-2">
          <button
            onClick={onUndo}
            disabled={!hasPlacements}
            className="rounded-md px-3 py-1 text-xs bg-white/10 hover:bg-white/20 disabled:opacity-40"
          >
            Undo
          </button>
          <button
            onClick={onClear}
            disabled={!hasPlacements}
            className="rounded-md px-3 py-1 text-xs bg-white/10 hover:bg-white/20 disabled:opacity-40"
          >
            Clear
          </button>
        </div>
      </div>

      {/* Tray body */}
      {open && (
        <div className="w-full">
          <div className="flex items-center justify-between py-2 px-1 pl-[0.5rem]">
            {/* Scroll container (takes remaining width) */}
            <div
              ref={scrollRef}
              className="
          flex-1 min-w-0
          overflow-x-auto no-scrollbar
          pr-2
          cursor-grab
          [-webkit-overflow-scrolling:touch]
          [scrollbar-gutter:stable]
        "
            >
              {/* Wide inline content to actually overflow */}
              <div className="inline-flex items-center gap-3">
                {CHIP_DEFS.map(({ value, file }) => {
                  const active = selectedChip === value;
                  return (
                    <button
                      key={value}
                      onClick={() => setSelectedChip(value)}
                      className="relative shrink-0 w-[40px] h-[40px] rounded-full flex items-center justify-center focus:outline-none"
                      title={`${value}`}
                    >
                      <img
                        src={chipSrc(file)}
                        alt={`${file} chip`}
                        className="w-[40px] h-[40px] pointer-events-none select-none"
                        draggable={false}
                      />
                      {active && (
                        <span
                          className="absolute -inset-[0px] rounded-full pointer-events-none"
                          style={{
                            boxShadow: "0 0 5px 5px rgba(255, 234, 74, 0.8)",
                          }}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Bet button */}
            <button
              onClick={onBet}
              disabled={!canPlaceBets || !hasPlacements}
              className="ml-3 shrink-0 rounded-xl px-4 py-2 font-bold bg-[#214f9a] hover:bg-[#285db3] text-white disabled:opacity-50 shadow-[0_6px_0_#16396f]"
              style={{ transition: "transform .05s" }}
              onMouseDown={(e) =>
                (e.currentTarget.style.transform = "translateY(2px)")
              }
              onMouseUp={(e) =>
                (e.currentTarget.style.transform = "translateY(0)")
              }
            >
              <span className="inline-flex items-center gap-2">Bet</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
