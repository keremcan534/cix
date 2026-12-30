// Jeton Yükle's "Popüler" ribbon: the coin packs most people really bought, counted from the paid orders (owners, 30
// Dec 2026), never written by hand, so the word is always true. Counted by people first, then by sales: one person
// buying the same pack many times doesn't make it popular. The stores (Google Play and the App Store) and the card are
// counted apart. Refunded, sandbox and test purchases don't count.
import { db, env } from './core.mjs';

const KEEP_MS = Number(env.POPULAR_PACKS_CACHE_MS ?? 3_600_000);
/** At most this many packs carry the ribbon, and only one that this many people bought. */
export const POPULAR_MAX = 2;
export const POPULAR_MIN_PEOPLE = 2;

const SQL = {
  store: `SELECT product_id AS code FROM purchases
           WHERE status = 'credited' AND NOT sandbox AND platform IN ('android', 'ios') AND product_id LIKE 'coins\\_%'
           GROUP BY product_id HAVING count(DISTINCT user_id) >= $1 ORDER BY count(DISTINCT user_id) DESC, count(*) DESC, min(coins) LIMIT $2`,
  card: `SELECT package_code AS code FROM store_orders
          WHERE status = 'credited' AND NOT sandbox AND package_code <> 'custom'
          GROUP BY package_code HAVING count(DISTINCT user_id) >= $1 ORDER BY count(DISTINCT user_id) DESC, count(*) DESC, min(coins) LIMIT $2`,
};
const kept = { store: null, card: null };

/** The popular packs of `kind` ('store': product ids, 'card': package codes), counted at most once an hour. A failed count keeps the last one: the shop never waits on it or fails for it. */
export async function popularPacks(kind) {
  const k = kept[kind];
  if (k && Date.now() - k.at < KEEP_MS) return k.codes;
  // Marked first: requests of the same moment don't count again.
  kept[kind] = { at: Date.now(), codes: k?.codes ?? new Set() };
  try {
    const { rows } = await db.query(SQL[kind], [POPULAR_MIN_PEOPLE, POPULAR_MAX]);
    kept[kind].codes = new Set(rows.map((r) => r.code));
  } catch (e) {
    console.error('[popular packs]', kind, String(e?.message ?? e).slice(0, 200));
  }
  return kept[kind].codes;
}
