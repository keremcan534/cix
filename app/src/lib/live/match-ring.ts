// Hemen Tanış's card (server/api/match-rings.mjs): "Biri tanışmak istiyor · Katıl" on a streamer's phone for the seconds a
// man waits, "Biri seninle tanışmak istiyor · Katıl" on a man's while a streamer does. Which of the server's cards shows, and the one-shot wish to start Hemen Tanış from another screen
// ("Başka biriyle tanış"). Pure, so node --test can check it; the store is in lib/live/one-on-one.
import type { CallMode } from '@/lib/live/one-on-one';

/**
 * Someone who waits. No name: who it is shows once I joined, as in any match. `earn`: the diamonds a minute brings me when
 * he pays, else 0. `cost` (a man's card): one of my free matches, of so many seconds, or a paid one. `endsAt` is this
 * phone's clock.
 */
export type MatchRing = { id: number; mode: CallMode; earn: number; cost?: { free: boolean; seconds: number }; endsAt: number };

/** What the server says a match is to me; one that can't be read is a paid one, never a free one it might not be. */
function readCost(v: unknown): { cost?: MatchRing['cost'] } {
  if (v === undefined) return {};
  const c = v as { free?: unknown; seconds?: unknown } | null;
  const free = c?.free === true && typeof c.seconds === 'number' && c.seconds > 0;
  return { cost: { free, seconds: free ? (c.seconds as number) : 0 } };
}

/** The server rings this long (match-rings.mjs RING_S). */
const RING_S = 40;

/** The cards in GET /api/calls/current?rings=1 (none from an older server), at `now`. */
export function readRings(v: unknown, now: number): MatchRing[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((r: { id?: unknown; mode?: unknown; seconds?: unknown; earn?: unknown; cost?: unknown } | null) =>
    r && Number.isSafeInteger(r.id) && (r.mode === 'voice' || r.mode === 'video') && typeof r.seconds === 'number' && r.seconds > 0
      ? [{ id: r.id as number, mode: r.mode, earn: typeof r.earn === 'number' && r.earn > 0 ? r.earn : 0, ...readCost(r.cost), endsAt: now + Math.min(RING_S, r.seconds) * 1000 }]
      : [],
  );
}

/** The one card on screen: the longest waiting that hasn't run out and that I didn't decline or miss (`gone`). */
export const firstRing = (rings: MatchRing[], gone: ReadonlySet<number>, now: number) => rings.find((r) => r.endsAt > now && !gone.has(r.id)) ?? null;

// In memory, not in the screen's address: a link from outside the app must not start a match by itself.
let ask: CallMode | null = null;
/** The next Hemen Tanış screen starts this kind by itself. */
export const askMatch = (mode: CallMode) => void (ask = mode);
export function takeMatchAsk(): CallMode | null {
  const m = ask;
  ask = null;
  return m;
}
