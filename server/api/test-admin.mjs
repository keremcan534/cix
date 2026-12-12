// Test server only (ALLOW_TEST_TOPUP=1): admin accounts are at the top of everything, so the owner can try every
// feature. Their Cömertlik and Yankı points read as the top level of Seviye ayarları (levels.mjs topPoints; wealth-points.mjs wealthPointsOf,
// wallet.mjs charmPointsOf: every gate and level shown); coins, SVIP, rank and room XP are filled on GET /api/me
// (index.mjs fillTestAdmin). Rankings read their own sums and stay as they are. TEST_ADMIN_MAX=0 turns it off (the
// tests' default, test/harness.mjs). Off in production, where ALLOW_TEST_TOPUP is 0.
// Test hesapları (Canlı ayarlar › test_ids, 12 Dec 2026): on any server, the app IDs listed there read their Cömertlik and
// Yankı at the top level too (only those; coins, SVIP and the rest stay real).
import { anyId, env, idsValue } from './core.mjs';
import { testIdsOf } from './live-registry.mjs';
import { live } from './live-settings.mjs';

export const TEST_ADMIN = env.ALLOW_TEST_TOPUP === '1' && env.TEST_ADMIN_MAX !== '0';

/** Which of `ids` are admin accounts, on the test server only (otherwise none, without a query). */
export async function testAdminsOf(c, ids) {
  if (!TEST_ADMIN || !ids.length) return new Set();
  const r = await c.query(`SELECT id FROM users WHERE ${anyId('id', 1, ids)} AND role = 'admin'`, [idsValue(ids)]);
  return new Set(r.rows.map((x) => x.id));
}

/** Which of `ids` are Test hesapları (live test_ids, by app ID), on any server; none without a query when the list is empty. */
export async function testAccountsOf(c, ids) {
  const nos = testIdsOf(live().testIds) ?? [];
  if (!nos.length || !ids.length) return new Set();
  const r = await c.query(`SELECT id FROM users WHERE ${anyId('id', 1, ids)} AND public_no::text = ANY($2::text[])`, [idsValue(ids), nos]);
  return new Set(r.rows.map((x) => x.id));
}

/** `points` (id → points) with each test admin (test server) and each Test hesabı among `ids` raised to `top`. */
export async function withTopFor(c, ids, points, top) {
  for (const id of [...(await testAdminsOf(c, ids)), ...(await testAccountsOf(c, ids))]) points.set(id, Math.max(points.get(id) ?? 0, top));
  return points;
}
