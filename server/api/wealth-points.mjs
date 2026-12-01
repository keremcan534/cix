// Cömertlik points: the coins a person spent, summed from the ledger (levels.mjs turns them into a level). Read by
// /api/me (wealthXp), profiles, the shop and the level drops (levels-admin.mjs) and the API games' level gate.
import { topPoints, withOffsets } from './levels.mjs';
import { TEST_ADMIN, withTopFor } from './test-admin.mjs';

/**
 * Spending that counts for Cömertlik (ledger alias `l`): coins spent, not an API game's stake (ref gp:…, made by the
 * server), not a row marked uncounted (spends of features retired on 30 Nov 2026, migration 183), not coins handed on,
 * not a Jeton Noktası selling coins on, not coins taken back for a refund. levels-admin.mjs reads the same rows to see
 * who has been inactive.
 */
export const COUNTED_SPEND = `l.currency = 'coin' AND l.amount < 0 AND l.ref NOT LIKE 'gp:%' AND NOT coalesce(l.detail ? 'uncounted', false)
        AND l.reason !~* '(transfer|jeton gönder)' AND l.reason !~ '^(Jeton Noktası satışı|İade:)'`;

/**
 * Spending that counts for Cömertlik (as the app's countsForWealth). The part of a spend paid with reward coins
 * ('odul'), Oda roketi prizes ('ugurlu') or coins of a refunded purchase (coin_lots.refunded_by, read now, so a refund
 * drops the points the moment it lands) never counts either.
 */
export async function wealthPoints(c, userId) {
  return (await wealthPointsOf(c, [userId])).get(userId) ?? 0;
}

/** wealthPoints of many people in one query (other people's levels in lists, profiles.mjs): id → points. */
export async function wealthPointsOf(c, ids) {
  const r = await c.query(
    `SELECT l.user_id, coalesce(sum(-l.amount - coalesce(x.skip, 0)), 0) AS n FROM ledger l
       LEFT JOIN LATERAL (SELECT sum((p->>'amount')::bigint) AS skip
                            FROM jsonb_array_elements(coalesce(l.detail->'lots', '[]'::jsonb)) p
                            LEFT JOIN coin_lots k ON k.id = (p->>'lot')::bigint
                           WHERE p->>'channel' IN ('odul', 'ugurlu') OR k.refunded_by IS NOT NULL) x ON true
      WHERE l.user_id = ANY($1::uuid[]) AND ${COUNTED_SPEND}
      GROUP BY l.user_id`,
    [ids],
  );
  // Less what level drops took off (levels-admin.mjs); test server: admins at the top level (test-admin.mjs).
  const points = await withOffsets(c, 'wealth', new Map(r.rows.map((x) => [x.user_id, Number(x.n)])));
  return TEST_ADMIN ? withTopFor(c, ids, points, topPoints('wealth')) : points;
}
