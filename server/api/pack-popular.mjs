// Jeton Yükle's "Popüler" ribbon: which coin amounts people really buy, counted from the paid sales of the
// last 30 days (owners, 30 Dec 2026), never written by hand, so the word is always true. Every way of buying counts together: Google Play, the App
// Store, the card and the Coins Banks' sales of exactly that many coins; so the ribbon is the same on every tab. By
// people first: one person buying the same amount many times doesn't make it popular. Refunded, taken back, sandbox
// and test purchases don't count.
import { db, env } from './core.mjs';

const KEEP_MS = Number(env.POPULAR_PACKS_CACHE_MS ?? 3_600_000);
/** At most this many packs carry the ribbon, and only one that this many people bought. */
export const POPULAR_MAX = 2;
export const POPULAR_MIN_PEOPLE = 3;
/** Rolling: a sale older than this no longer counts. */
export const POPULAR_DAYS = 30;

const SQL = `SELECT coins::int AS coins FROM (
    SELECT user_id AS who, coins FROM purchases WHERE status = 'credited' AND NOT sandbox AND platform IN ('android', 'ios', 'web')
       AND created_at >= now() - make_interval(days => $2)
    UNION ALL
    SELECT t.to_user, t.coins FROM coin_transfers t
     WHERE t.kind IN ('bank_sale', 'admin_load') AND t.coins <= 1000000
       AND t.created_at >= now() - make_interval(days => $2) AND NOT EXISTS (SELECT 1 FROM coin_transfers x WHERE x.reverses = t.id)
  ) sold GROUP BY coins HAVING count(DISTINCT who) >= $1 ORDER BY count(DISTINCT who) DESC, count(*) DESC, coins`;
let kept = null;

/**
 * The popular ones of `onSale` (the coin amounts of the packs on a shelf), counted at most once an hour. A failed
 * count keeps the last one: the shop never fails for it.
 */
export async function popularCoins(onSale) {
  if (!kept || Date.now() - kept.at >= KEEP_MS) {
    // Marked first: requests of the same moment don't count again.
    const next = (kept = { at: Date.now(), coins: kept?.coins ?? [] });
    try {
      next.coins = (await db.query(SQL, [POPULAR_MIN_PEOPLE, POPULAR_DAYS])).rows.map((r) => r.coins);
    } catch (e) {
      console.error('[popular packs]', String(e?.message ?? e).slice(0, 200));
    }
  }
  const shelf = new Set(onSale);
  return new Set(kept.coins.filter((n) => shelf.has(n)).slice(0, POPULAR_MAX));
}
