// Jeton Yükle's VIP line: how far the next VIP level is, and whether the chosen load reaches it (owners, 30 Dec 2026).
// Only the loaded coins are points, never their gift (server/api/purchases.mjs, web-store.mjs › addVipPoints). Pure,
// for the unit tests; the levels are the live ones (lib/levels-live-core vipLevelsOf).
import { LANG } from '@/lib/i18n';

const ONES = ['', 'e', 'ye', 'e', 'e', 'e', 'ya', 'ye', 'e', 'a'];
const TENS = ['', 'a', 'ye', 'a', 'a', 'ye', 'a', 'e', 'e', 'a'];
/** "VIP 3'e", "VIP 6'ya", "VIP 10'a" (1–99); without the suffix in the other languages, whose sentences have their own. */
export function toVip(level: number, lang: string = LANG): string {
  return lang === 'tr' ? `VIP ${level}'${ONES[level % 10] || TENS[Math.floor(level / 10) % 10]}` : `VIP ${level}`;
}

export type VipNext = { kind: 'top'; level: number } | { kind: 'reach'; level: number } | { kind: 'left'; level: number; points: number };
/** 'reach': this load of `coins` takes the person to `level`; 'left': `points` still missing to the next level; 'top': no level above. */
export function vipNext(levels: { level: number; xp: number }[], xp: number, coins: number): VipNext {
  const at = (points: number) => levels.reduce((n, l) => (points >= l.xp ? Math.max(n, l.level) : n), 0);
  const now = at(xp);
  const next = levels.find((l) => l.level > now && l.xp > xp);
  if (!next) return { kind: 'top', level: now };
  const after = at(xp + coins);
  return after > now ? { kind: 'reach', level: after } : { kind: 'left', level: next.level, points: next.xp - xp };
}
