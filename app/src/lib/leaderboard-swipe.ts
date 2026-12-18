// Sıralama's sideways swipe (the owners, 18 Dec 2026): the periods first, then the board next to it, in the order the
// screen draws them. Pure, so tests can read it; app/siralama applies it.
export type SwipeBoard<B extends string, P extends string> = { key: B; periods: readonly P[] };

/**
 * Where a swipe leads: `1` (to the left) the next period, past the last one the next board's first; `-1` the other way.
 * A board without periods is one stop. Null at either end.
 */
export function swipeStop<B extends string, P extends string>(
  boards: readonly SwipeBoard<B, P>[],
  board: B,
  period: P,
  dir: 1 | -1,
): { board: B; period?: P } | null {
  const at = boards.findIndex((b) => b.key === board);
  if (at < 0) return null;
  const { periods } = boards[at];
  const i = periods.indexOf(period);
  const within = i < 0 ? undefined : periods[i + dir];
  if (within !== undefined) return { board, period: within };
  const next = boards[at + dir];
  return next ? { board: next.key, period: dir > 0 ? next.periods[0] : next.periods[next.periods.length - 1] } : null;
}
