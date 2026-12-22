// How much one phone may send to the others in a room over the voice connection. Room chat, seat emoji, questions,
// Hamle and free Hareketli go phone to phone (lib/live/room-bus): the server never sees them, so a modified app could
// send them as fast as its line allows and make every phone redraw the room for each one. Each sender gets a budget per
// kind (a token bucket: `perSec` refill, at most `burst` at once); past it their packets are dropped on arrival.
// Server packets (gifts, paid effects) have no budget.

export type Rate = { perSec: number; burst: number };

/** Far above what a person types or taps; a flood stays within a few packets a second. */
export const PEER_RATES: Readonly<Record<string, Rate>> = {
  chat: { perSec: 1, burst: 5 },
  react: { perSec: 3, burst: 8 },
  q: { perSec: 0.5, burst: 3 },
  qpick: { perSec: 1, burst: 4 },
  act: { perSec: 2, burst: 4 },
  anim: { perSec: 2, burst: 4 },
  duet: { perSec: 1, burst: 4 },
  // The striker of whoever is on turn at a Fiske table, ten times a second while it is moved (components/tables/fiske).
  aim: { perSec: 15, burst: 20 },
};

/** Senders remembered at most (a room has a few hundred people); past it the budgets start afresh. */
const MAX_KEYS = 2_000;

/** A budget for one room screen: `take(from, kind, now)` answers whether this packet is shown. */
export function newPeerBudget(rates: Readonly<Record<string, Rate>> = PEER_RATES) {
  const buckets = new Map<string, { tokens: number; at: number }>();
  return function take(from: string, kind: string, now: number): boolean {
    const rate = rates[kind];
    if (!rate) return true;
    const key = `${kind}\n${from}`;
    let b = buckets.get(key);
    if (!b) {
      if (buckets.size >= MAX_KEYS) buckets.clear();
      b = { tokens: rate.burst, at: now };
      buckets.set(key, b);
    }
    b.tokens = Math.min(rate.burst, b.tokens + (Math.max(0, now - b.at) / 1000) * rate.perSec);
    b.at = now;
    if (b.tokens < 1) return false;
    b.tokens -= 1;
    return true;
  };
}

/** A phone's packet is a short line (room-bus parseSignal keeps 300 characters); anything longer is never read. */
export const MAX_PEER_PACKET = 4_096;
