const toRoundNumber = (value) => {
  const n = Number(value || 0);
  return Number.isFinite(n) ? +n.toFixed(2) : 0;
};

export function groupBetsByRound({ bets = [], rounds = [], orderedRoundIds = null } = {}) {
  const roundMap = new Map();
  for (const round of rounds) {
    if (round?.roundId) {
      roundMap.set(round.roundId, round);
    }
  }

  const grouped = new Map();
  for (const bet of bets) {
    const roundId = String(bet?.roundId || "").trim();
    if (!roundId) continue;

    let entry = grouped.get(roundId);
    if (!entry) {
      const roundDoc = roundMap.get(roundId) || null;
      const outcome =
        roundDoc?.outcome?.top && roundDoc?.outcome?.bottom
          ? {
              top: roundDoc.outcome.top,
              bottom: roundDoc.outcome.bottom,
              number: roundDoc.outcome.number ?? null,
            }
          : bet.outcomeTop && bet.outcomeBottom
            ? {
                top: bet.outcomeTop,
                bottom: bet.outcomeBottom,
                number: bet.outcomeNumber ?? null,
              }
            : null;

      entry = {
        roundId,
        game: bet.game || roundDoc?.game || null,
        phase: roundDoc?.phase || (bet.win !== undefined ? "SETTLED" : "OPEN"),
        outcome,
        aggregatedTransactionId: bet.aggregatedTransactionId || null,
        settlementTransactionId: bet.settlementTransactionId || null,
        createdAt: bet.createdAt || roundDoc?.createdAt || null,
        totalStake: 0,
        totalPayout: 0,
        totalNet: 0,
        betCount: 0,
        hasSettledBet: false,
        bets: [],
      };
      grouped.set(roundId, entry);
    }

    const stake = toRoundNumber(bet.stake);
    const hasOutcome = typeof bet.win === "boolean";
    const payout = hasOutcome ? toRoundNumber(bet.payout) : 0;
    const net = hasOutcome ? toRoundNumber(bet.net ?? payout - stake) : 0;

    if (!entry.aggregatedTransactionId && bet.aggregatedTransactionId) {
      entry.aggregatedTransactionId = bet.aggregatedTransactionId;
    }
    if (!entry.settlementTransactionId && bet.settlementTransactionId) {
      entry.settlementTransactionId = bet.settlementTransactionId;
    }
    if (!entry.outcome && bet.outcomeTop && bet.outcomeBottom) {
      entry.outcome = {
        top: bet.outcomeTop,
        bottom: bet.outcomeBottom,
        number: bet.outcomeNumber ?? null,
      };
    }

    const betTs = bet.createdAt ? new Date(bet.createdAt).getTime() : 0;
    const entryTs = entry.createdAt ? new Date(entry.createdAt).getTime() : 0;
    if (betTs > entryTs) {
      entry.createdAt = bet.createdAt;
    }

    entry.totalStake = toRoundNumber(entry.totalStake + stake);
    entry.totalPayout = toRoundNumber(entry.totalPayout + payout);
    entry.totalNet = toRoundNumber(entry.totalNet + net);
    entry.betCount += 1;
    if (hasOutcome) {
      entry.hasSettledBet = true;
    }

    entry.bets.push({
      transactionId: bet.transactionId || null,
      type: bet.type,
      selection: bet.selection ?? null,
      stake,
      win: hasOutcome ? bet.win : null,
      payout: hasOutcome ? payout : null,
      net: hasOutcome ? net : null,
      createdAt: bet.createdAt || null,
    });
  }

  const order = Array.isArray(orderedRoundIds) && orderedRoundIds.length
    ? orderedRoundIds
    : Array.from(grouped.keys()).sort((a, b) => {
        const ta = new Date(grouped.get(a)?.createdAt || 0).getTime();
        const tb = new Date(grouped.get(b)?.createdAt || 0).getTime();
        return tb - ta;
      });

  return order
    .map((roundId) => grouped.get(roundId))
    .filter(Boolean)
    .map(({ hasSettledBet, ...rest }) => {
      const settled = hasSettledBet || rest.phase === "SETTLED";
      const status = !settled
        ? "PENDING"
        : rest.totalPayout > 0
          ? "WON"
          : "LOST";
      return {
        ...rest,
        status,
      };
    });
}
