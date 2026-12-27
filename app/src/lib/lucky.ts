// Şanslı hediye (server/api/lucky.mjs): the sender pays the package's price; the server draws a multiplier from the
// published odds and, on a win, credits price × multiplier to the sender in coins. The recipient earns only part of
// the gift value (the panel's share, 10 % by the owners' rule) as diamonds, and the same share is what the gift
// scores in PK. Brought back on 11 Dec 2026 behind a switch (Canlı ayarlar › Şanslı hediye, lucky_gifts_on).
//
// Live only: the server owns the packages, the odds, the draw and the records; lib/live/lucky reads them into this
// store (applyServerLucky) and this phone only shows them. No package, no odds and no result is made up here: until
// the server has answered (or while it says Şanslı is off) the store is empty and no screen shows anything of it.
import { useSyncExternalStore } from 'react';

import { ODDS_TOTAL } from '@/lib/lucky-art';

export const LUCKY_MIN_AGE = 18;
/** Most people one Şanslı send reaches (server/api/lucky.mjs MAX_TO). */
export const LUCKY_MAX_TO = 20;

/** mult 0 = "Ödül yok". Every package lists it, so the shown table always adds up to 100 %. */
export type LuckyTier = { mult: number; weight: number };
export type LuckyGift = { id: string; name: string; emoji: string; price: number; enabled: boolean; tiers: LuckyTier[] };
export type LuckyConfig = {
  version: number;
  gifts: LuckyGift[];
  /** Wins from this multiplier up are told to the room (the strip turns gold). */
  announceFrom: number;
};
/** One draw of a send I made, as the server played it. */
export type LuckyRecord = {
  txId: string;
  at: string;
  ts: number;
  roomId: string;
  giftId: string;
  giftName: string;
  emoji: string;
  toId: string;
  price: number;
  mult: number;
  reward: number;
  configVersion: number;
};
type State = {
  config: LuckyConfig;
  records: LuckyRecord[];
  /** Which packages take sends today (the server's daily reward limit) and whether I may send (18+). */
  open: Record<string, boolean>;
  allowed: boolean;
  /** The Cömertlik level Şanslı hediye asks when mine is below it (Canlı ayarlar › lucky_min_wealth), else null. */
  needWealth: number | null;
};

const EMPTY: State = { config: { version: 0, gifts: [], announceFrom: 50 }, records: [], open: {}, allowed: false, needWealth: null };
let state: State = EMPTY;
const listeners = new Set<() => void>();
const emit = (patch: Partial<State>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};
export const getLucky = () => state;
export function useLucky() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => state,
  );
}

/** The recipient's share of the value: the owners' rule is 10 % (24 Nov 2026), the panel sets it (lucky-rules.mjs
 *  sharePct) and GET /api/lucky `share` carries it. */
export const LUCKY_RECIPIENT_SHARE = 0.1;
let shareNow = LUCKY_RECIPIENT_SHARE;
export const luckyShare = () => shareNow;
/** The server's share; anything not a fraction above 0 and at most 1 is ignored. */
export const setLuckyShare = (v: unknown) => {
  if (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 1) shareNow = v;
};

/** "%0,001" style; odds are shown exactly as configured (whole numbers out of 100,000). */
export const oddsLabel = (weight: number) => `%${((weight / ODDS_TOTAL) * 100).toLocaleString('tr-TR', { maximumFractionDigits: 3 })}`;
export const maxMult = (g: LuckyGift) => Math.max(0, ...g.tiers.filter((t) => t.weight > 0).map((t) => t.mult));
export const luckyGift = (id: string) => state.config.gifts.find((g) => g.id === id);

/** Why a package can't take new sends right now (null = it can); the server checks again on every send. */
export function unavailable(g: LuckyGift): string | null {
  if (!g.enabled) return 'Bu Şanslı hediye şu an kapalı.';
  return state.open[g.id] === false ? 'Günlük ödül limiti doldu; bu hediye yarın yeniden açılır.' : null;
}

/** The server's packages (GET /api/lucky) and my own sends, already as this phone's records (newest first). */
export function applyServerLucky(r: { version: number; gifts: LuckyGift[]; announceFrom: number; open: Record<string, boolean>; allowed: boolean; needWealth?: number | null; records?: LuckyRecord[] }) {
  emit({
    needWealth: r.needWealth ?? null,
    config: { version: r.version, gifts: r.gifts, announceFrom: r.announceFrom },
    open: r.open,
    allowed: r.allowed,
    ...(r.records && { records: r.records.slice(0, 200) }),
  });
}
/** A send the server just played, at the top of my history. */
export function addServerRecords(records: LuckyRecord[]) {
  const seen = new Set(records.map((r) => r.txId));
  emit({ records: [...records, ...state.records.filter((r) => !seen.has(r.txId))].slice(0, 200) });
}
/** Şanslı is off (or this server has none): nothing of it stays on the phone. */
export function clearLucky() {
  if (state !== EMPTY) emit(EMPTY);
}
