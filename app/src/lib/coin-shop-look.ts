// How the Jeton Yükle screen shows its packs (app/cuzdan): the true "En avantajlı" pack (most coins per lira, read from
// the prices the store shows) and the cards' size from the room there is. Only what is true is shown: a pack is called
// popular only by the server's count of real buyers (server/api/pack-popular.mjs), nothing counts down, nothing claims to be running out (Google Play's and the consumer law's rules on
// misleading offers). Plain functions, checked by tests/coin-shop-look.test.ts and tests/card-pay.test.ts.
import { tl } from '@/lib/card-pay';

/**
 * A price as the store wrote it ("29,99 TL", "₺1.279,99", "TRY 23.599,99", "$4.99") in its units, or null when it
 * can't be read. The last separator followed by one or two digits is the decimal mark; the others group thousands.
 */
export function parsePrice(text: string): number | null {
  const s = text.replace(/[^\d.,]/g, '');
  if (!/\d/.test(s)) return null;
  const m = /^(.*?)([.,])(\d{1,2})$/.exec(s);
  const whole = (m ? m[1] : s).replace(/[.,]/g, '');
  const n = Number(m ? `${whole}.${m[3]}` : whole);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * The key of the pack giving the most coins per unit of money (bonuses counted), when every price can be read and
 * one pack really is ahead (by at least 1 %); null otherwise, so the badge never guesses.
 */
export function bestValue(packs: { key: string; coins: number; price: string }[]): string | null {
  if (packs.length < 2) return null;
  const rates = packs.map((p) => ({ key: p.key, rate: (() => { const v = parsePrice(p.price); return v ? p.coins / v : null; })() }));
  if (rates.some((r) => r.rate === null)) return null;
  const sorted = [...rates].sort((a, b) => b.rate! - a.rate!);
  return sorted[0].rate! >= sorted[1].rate! * 1.01 ? sorted[0].key : null;
}

/** How a pack card is drawn: its height, the space between rows, its picture's size, and lying down (`side`) or not. */
export type PackLayout = { tile: number; gap: number; art: number; side: boolean };
const TILE_MIN = 48;
const TILE_MAX = 128;
/** Below this the picture on top of the words leaves no room for the picture: it goes to their left. */
const TILE_UPRIGHT = 84;

/**
 * The cards for `rows` rows in `space` dp, so that every pack is on the screen at once (owners, 30 Dec 2026: "tüm
 * paketler sığsın"): as tall as the room allows, up to TILE_MAX (no big empty cards). With less room than the smallest
 * card needs, the smallest is kept and the list scrolls. `lines`: lines of words on a card (2, or 3 with a gift).
 */
export function packLayout(space: number, rows: number, lines: 2 | 3 = 3): PackLayout {
  const n = Math.max(1, rows);
  const gap = space / n < 96 ? 6 : 8;
  const tile = Math.min(TILE_MAX, Math.max(TILE_MIN, Math.floor((space - gap * (n - 1)) / n)));
  const side = tile < TILE_UPRIGHT;
  const words = lines === 3 ? 48 : 35;
  return { tile, gap, side, art: side ? Math.min(30, tile - 16) : Math.min(66, tile - words - 10) };
}

/**
 * A store's price as the card tab writes it: "₺253,00" and "TRY 253.00" → "253 TL" (owners, 30 Dec 2026: both tabs
 * alike). Only lira is rewritten, never the amount; another currency stays as the store wrote it.
 */
export function shownPrice(text: string): string {
  const v = /₺|TRY|\bTL\b/i.test(text) ? parsePrice(text) : null;
  return v === null ? text : tl(Math.round(v * 100));
}

/** The card's packs shown before "Diğer 3 paketi göster" (owners, 30 Dec 2026: three rows, nothing squeezed). */
export const SHOWN_FIRST = 9;
/**
 * Which packs wait behind the "show the others" row: the last ones that aren't popular, so that SHOWN_FIRST stay.
 * With no more than that many packs nothing is hidden.
 */
export function shelved<T extends { id: string; popular?: boolean }>(packs: T[], keep = SHOWN_FIRST): { shown: T[]; hidden: T[] } {
  const out = new Set<string>();
  for (let i = packs.length - 1; i >= 0 && packs.length - out.size > keep; i--) if (!packs[i].popular) out.add(packs[i].id);
  return { shown: packs.filter((p) => !out.has(p.id)), hidden: packs.filter((p) => out.has(p.id)) };
}
