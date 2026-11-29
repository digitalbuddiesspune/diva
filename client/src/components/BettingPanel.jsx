import { useRef, useState, useLayoutEffect } from "react";
import BetGroup from "./BetGroup";
import PlainTile from "./PlainTile";
import ColorImage from "./ColorImage";
import Chip from "./Chip";
import ChipTray from "./ChipTray";
import { COLORS } from "../utils/constants";
import { fmtMult } from "../utils/formatters";
import ResultButton from "./ResultButton";

export default function BettingPanel({
  collapsed,
  setCollapsed,
  slide,
  setSlide,
  canPlaceBets,
  bettingOpen,
  placements,
  addPlacement,
  cfg,
  numberMap,
  // outcome for showing result button
  headlineOutcome,
  showResultBox,

  // chip tray
  chipTrayOpen,
  setChipTrayOpen,
  selectedChip,
  setSelectedChip,
  undoPlacement,
  clearPlacements,
  placeAllBets,

  // stats overlay trigger (overlay itself is rendered elsewhere via portal)
  statsOpen,
  setStatsOpen,
}) {
  // ----- Drag-to-swipe state -----
  // ----- Drag-to-swipe (horizontal) -----
  const viewportRef = useRef(null); // overflow-hidden viewport
  const startXRef = useRef(0);
  const startYRef = useRef(0);
  const pointerDownRef = useRef(false);
  const draggingRef = useRef(false); // true only when we decided it's a horizontal swipe
  const swipedRef = useRef(false); // did this gesture swipe? (used to cancel clicks safely)
  const [dragDx, setDragDx] = useState(0); // px while dragging
  const [vw, setVw] = useState(0); // viewport width

  // Measure viewport width so we can convert px -> %
  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const measure = () => setVw(el.getBoundingClientRect().width || 0);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const onPointerDown = (e) => {
    if (e.pointerType === "mouse" && e.buttons !== 1) return;
    startXRef.current = e.clientX;
    startYRef.current = e.clientY;
    draggingRef.current = false;
    swipedRef.current = false;
    setDragDx(0);
    pointerDownRef.current = true;
  };

  const onPointerMove = (e) => {
    if (!pointerDownRef.current) return;
    const dx = e.clientX - startXRef.current;
    const dy = e.clientY - startYRef.current;

    if (draggingRef.current) {
      setDragDx(dx);
      // only prevent default when actually dragging
      e.preventDefault();
      return;
    }

    const absX = Math.abs(dx);
    const absY = Math.abs(dy);

    const START_THRESHOLD = 12;
    const HORIZ_BIAS = 6;

    if (absX > START_THRESHOLD && absX > absY + HORIZ_BIAS) {
      draggingRef.current = true;
      // viewportRef.current?.setPointerCapture?.(e.pointerId);
      try {
        viewportRef.current?.setPointerCapture?.(e.pointerId);
      } catch {}
      viewportRef.current?.classList.add("cursor-grabbing");
      setDragDx(dx);
    }
  };

  const finishDrag = () => {
    // if (!draggingRef.current) return;
    const wasDragging = draggingRef.current;
    draggingRef.current = false;
    pointerDownRef.current = false;

    // const dx = dragDx;
    // const THRESH = 50;
    // if (Math.abs(dx) > THRESH) {
    //   if (dx < 0 && slide < 1) {
    //     setSlide(1);
    //     swipedRef.current = true;
    //   } else if (dx > 0 && slide > 0) {
    //     setSlide(0);
    //     swipedRef.current = true;
    //   }
    // }
    if (wasDragging) {
      const dx = dragDx;
      const THRESH = 50;
      if (Math.abs(dx) > THRESH) {
        if (dx < 0 && slide < 1) {
          setSlide(1);
          swipedRef.current = true;
        } else if (dx > 0 && slide > 0) {
          setSlide(0);
          swipedRef.current = true;
        }
      }
    }

    draggingRef.current = false;
    viewportRef.current?.classList.remove("cursor-grabbing");
    setDragDx(0);
  };

  const onPointerUp = () => finishDrag();
  const onPointerCancel = () => finishDrag();
  const onPointerLeave = () => finishDrag();

  const onClickCapture = (e) => {
    if (swipedRef.current) {
      e.preventDefault();
      e.stopPropagation();
    }
    swipedRef.current = false;
  };

  // Transform calculation (single slide now, no swiping)
  const basePct = 0;
  const dragPct = 0;
  const translatePct = 0;
  const trackClass = "flex";

  return (
    <section
      className={`absolute ${
        collapsed
          ? "bottom-0"
          : "bottom-[-8rem] bg-gradient-to-b from-transparent from-15% to-blue-900 to-50%"
      } left-0 right-0 z-20  transition-all max-w-[426.5px] px-[0.5rem] pt-5 mx-auto duration-300 no-scrollbar ${
        collapsed ? "h-8" : "max-h-[100vh]"
      }`}
    >
      <div className="mx-auto max-w-[450px] w-full relative">
        {/* Result pill above collapse arrow, mirrors video outcome display */}
        {showResultBox && headlineOutcome?.outcome && (
          <div className="absolute -top-[12rem] left-1/2 -translate-x-1/2 z-30">
            <ResultButton
              top={headlineOutcome.outcome.top}
              bottom={headlineOutcome.outcome.bottom}
            />
          </div>
        )}

        {/* collapse/expand arrow */}
        <button
          onClick={() => setCollapsed(!collapsed)}
          className={`absolute -top-[3rem] left-1/2 -translate-x-1/2 bg-black/50 backdrop-blur-2xl  rounded-full px-2 py-1 text-sm`}
        >
          {collapsed ? (
            <img src="/assets/toDown.png" alt="" className="w-5" />
          ) : (
            <img src="/assets/toDown.png" alt="" className="rotate-180 w-5" />
          )}
        </button>

        {!collapsed && (
          <>
            {/* Top controls: Undo / Clear (mirrors ChipTray) */}
            <div className="flex items-center justify-end mb-2 px-1">
              <div className="flex items-center gap-2">
                <button
                  onClick={undoPlacement}
                  disabled={placements.length === 0}
                  className="rounded-md px-3 py-1 text-xs text-black bg-white/50 hover:bg-white/20 disabled:opacity-40"
                >
                  Undo
                </button>
                <button
                  onClick={clearPlacements}
                  disabled={placements.length === 0}
                  className="rounded-md px-3 py-1 text-xs text-black bg-white/50 hover:bg-white/20 disabled:opacity-40"
                >
                  Clear
                </button>
              </div>
            </div>
            {/* Single viewport (no swipe) */}
            <div
              ref={viewportRef}
              className="overflow-hidden mt-2" // mt to avoid button overlap
            >
              <div
                className={trackClass}
                style={{ transform: `translateX(${translatePct}%)` }}
              >
                {/* Single Slide: Numbers + quick bets, then colors & groups */}
                <div className="min-w-full px-1 pt-2 pb-1 space-y-2">
                  {/* Numbers grid (moved from old Slide 2) */}
                  <div className="mb-4 bg-black/20 rounded-md p-1 space-y-2">
                    <div className="grid grid-cols-9 gap-1.5">
                      {numberMap.map(({ n, top, bottom }, i) => {
                        const row = Math.floor(i / 9);
                        const isRedRow = row === 0 || row === 2;

                        return (
                          <button
                            key={n}
                            disabled={!canPlaceBets}
                            onClick={() => addPlacement("number", n)}
                            className={`rounded-lg ring-1 ring-white/10 relative hover:bg-white/10 disabled:opacity-40 ${
                              isRedRow ? "bg-red-500/40" : "bg-white/5"
                            }`}
                            title={`#${n} → top:${top}, bottom:${bottom}`}
                          >
                            <div className="text-[10px] relative font-mono text-slate-300 text-center">
                              {n}
                            </div>
                            <div className="mt-[-0.5rem] flex flex-col items-center justify-center gap-[2px]">
                              <ColorImage
                                color={top}
                                position="Top"
                                size={25}
                              />
                              <ColorImage
                                color={bottom}
                                position="Bottom"
                                size={25}
                              />
                            </div>

                            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                              {(() => {
                                const total = placements
                                  .filter(
                                    (p) =>
                                      p.type === "number" &&
                                      p.selection === n
                                  )
                                  .reduce(
                                    (sum, p) => sum + Number(p.amount || 0),
                                    0
                                  );
                                return total > 0 ? (
                                  <Chip value={total} />
                                ) : null;
                              })()}
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    <div className="text-xs flex font-semibold items-center justify-center">
                      <div className="text-[11px] text-white">
                        {fmtMult(cfg?.payouts?.numberExact)}
                      </div>
                    </div>
                  </div>

                  {/* Quick bets: Big/Small/Odd/Even (moved from old Slide 2) */}
                  <div className="mb-2 grid grid-cols-2 gap-2">
                    <PlainTile
                      onClick={() => addPlacement("big")}
                      disabled={!canPlaceBets}
                      label="Big (19–36)"
                      payout={cfg?.payouts?.halfEvenOdd}
                      placementsForThis={placements.filter(
                        (p) => p.type === "big"
                      )}
                    />
                    <PlainTile
                      onClick={() => addPlacement("small")}
                      disabled={!canPlaceBets}
                      label="Small (1–18)"
                      payout={cfg?.payouts?.halfEvenOdd}
                      placementsForThis={placements.filter(
                        (p) => p.type === "small"
                      )}
                    />
                    <PlainTile
                      onClick={() => addPlacement("odd")}
                      disabled={!canPlaceBets}
                      label="Odd"
                      payout={cfg?.payouts?.halfEvenOdd}
                      placementsForThis={placements.filter(
                        (p) => p.type === "odd"
                      )}
                    />
                    <PlainTile
                      onClick={() => addPlacement("even")}
                      disabled={!canPlaceBets}
                      label="Even"
                      payout={cfg?.payouts?.halfEvenOdd}
                      placementsForThis={placements.filter(
                        (p) => p.type === "even"
                      )}
                    />
                  </div>

                  {/* Colors & groups (old Slide 1) */}
                  <BetGroup
                    title="Top Colors"
                    type="top"
                    bettingOpen={canPlaceBets}
                    colors={COLORS}
                    payout={cfg?.payouts?.topColor}
                    placements={placements}
                    addPlacement={addPlacement}
                  />
                  <BetGroup
                    title="Bottom Colors"
                    type="bottom"
                    bettingOpen={canPlaceBets}
                    colors={COLORS}
                    payout={cfg?.payouts?.bottomColor}
                    placements={placements}
                    addPlacement={addPlacement}
                  />

                  {/* Groups + same/diff */}
                  <div className="grid grid-cols-2 gap-2">
                    <PlainTile
                      onClick={() => addPlacement("baseTop")}
                      disabled={!canPlaceBets}
                      label={
                        <div className="flex items-center gap-1">
                          <span>Base</span>
                          <div className="flex gap-0.5">
                            <ColorImage color="red" position="Top" size={25} />
                            <ColorImage
                              color="yellow"
                              position="Top"
                              size={25}
                            />
                            <ColorImage color="blue" position="Top" size={25} />
                          </div>
                        </div>
                      }
                      payout={cfg?.payouts?.topGroup}
                      placementsForThis={placements.filter(
                        (p) => p.type === "baseTop"
                      )}
                    />

                    <PlainTile
                      onClick={() => addPlacement("derivedTop")}
                      disabled={!canPlaceBets}
                      label={
                        <div className="flex items-center gap-1">
                          <span className="text-[0.8rem]">Derived</span>
                          <div className="flex gap-0.5">
                            <ColorImage
                              color="green"
                              position="Top"
                              size={25}
                            />
                            <ColorImage
                              color="white"
                              position="Top"
                              size={25}
                            />
                            <ColorImage
                              color="black"
                              position="Top"
                              size={25}
                            />
                          </div>
                        </div>
                      }
                      payout={cfg?.payouts?.topGroup}
                      placementsForThis={placements.filter(
                        (p) => p.type === "derivedTop"
                      )}
                    />

                    <PlainTile
                      onClick={() => addPlacement("baseBottom")}
                      disabled={!canPlaceBets}
                      label={
                        <div className="flex items-center gap-1">
                          <span>Base</span>
                          <div className="flex gap-0.5">
                            <ColorImage
                              color="red"
                              position="Bottom"
                              size={25}
                            />
                            <ColorImage
                              color="yellow"
                              position="Bottom"
                              size={25}
                            />
                            <ColorImage
                              color="blue"
                              position="Bottom"
                              size={25}
                            />
                          </div>
                        </div>
                      }
                      payout={cfg?.payouts?.bottomGroup}
                      placementsForThis={placements.filter(
                        (p) => p.type === "baseBottom"
                      )}
                    />

                    <PlainTile
                      onClick={() => addPlacement("derivedBottom")}
                      disabled={!canPlaceBets}
                      label={
                        <div className="flex items-center gap-1">
                          <span className="text-[0.8rem]">Derived</span>
                          <div className="flex gap-0.5">
                            <ColorImage
                              color="green"
                              position="Bottom"
                              size={25}
                            />
                            <ColorImage
                              color="white"
                              position="Bottom"
                              size={25}
                            />
                            <ColorImage
                              color="black"
                              position="Bottom"
                              size={25}
                            />
                          </div>
                        </div>
                      }
                      payout={cfg?.payouts?.bottomGroup}
                      placementsForThis={placements.filter(
                        (p) => p.type === "derivedBottom"
                      )}
                    />

                    <PlainTile
                      onClick={() => addPlacement("same")}
                      disabled={!canPlaceBets}
                      label="Same Pair"
                      payout={cfg?.payouts?.sameAny}
                      placementsForThis={placements.filter(
                        (p) => p.type === "same"
                      )}
                    />

                    <PlainTile
                      onClick={() => addPlacement("different")}
                      disabled={!canPlaceBets}
                      label="Different Pairs"
                      payout={cfg?.payouts?.different}
                      placementsForThis={placements.filter(
                        (p) => p.type === "different"
                      )}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Dots removed: single page */}

            {/* Chip palette / tray */}
            <ChipTray
              open={chipTrayOpen}
              setOpen={setChipTrayOpen}
              selectedChip={selectedChip}
              setSelectedChip={setSelectedChip}
              canPlaceBets={canPlaceBets}
              bettingOpen={bettingOpen}
              hasPlacements={placements.length > 0}
              onUndo={undoPlacement}
              onClear={clearPlacements}
              onBet={placeAllBets}
            />
          </>
        )}

        {/* Stats trigger strip – pinned to the bottom of the betting panel */}
        <button
          onClick={() => setStatsOpen(true)}
          className={`
            absolute ${collapsed ? "-bottom-4" : "bottom-0"} left-0 right-0
            z-30
            rounded-t-[1rem]
            bg-[#111827]
            border-t border-white/20
            text-center py-2 text-xs text-slate-300
          `}
        >
          ▲ Show Game Stats
        </button>
      </div>
    </section>
  );
}
