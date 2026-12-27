// The week closes after its referral rewards are written (28 Dec 2026: with period_close_days 0 the jobs closed the week
// first, the rewards fell into the new week and the agencies waited a week more for them), against a real Postgres.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';
import { periodOf, weekStart } from '../agency-lib.mjs';

// Test top-ups on: the centre may date an income (occurredAt) into last week.
const h = startApi({ AGENCY_JOBS: '0', ALLOW_TEST_TOPUP: '1' });
const { call, signUp } = h;
const ok = ([st, j], msg = '') => {
  assert.equal(st, 200, `${msg} ${j?.error ?? ''}`);
  return j;
};
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;

async function account(name, gender = null) {
  const s = await signUp(name);
  if (gender) await q('UPDATE users SET gender = $2 WHERE id = $1', [s.user.id, gender]);
  return { id: s.user.id, get: (p) => call('GET', p, null, s.session), post: (p, b) => call('POST', p, b, s.session) };
}

describe('Referans ödülü ait olduğu haftayla birlikte çekilebilir olur', () => {
  test('hafta, ödül yazıldıktan sonra kapanır; ikinci çalıştırma bir şey eklemez', async () => {
    const [admin, pOwner, bOwner] = await Promise.all(['Merkez', 'Üst sahibi', 'Alt sahibi'].map((n) => account(n)));
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
    const set = async (key, value) => ok(await admin.post('/api/admin/agency/settings', { key, value, reason: 'Test' }), key);
    await set('weekly_levels', { min_active: 1, active_usd: 1, new_weeks: 0, new_level: 'gonul', levels: [{ key: 'gonul', name: 'Gönül', rate: 0.5, from: 0, shown: false }] });
    await set('referral_policy', { pct: 0.05, free_weeks: 1, weeks: 7 });
    await set('commission_period', 'week');
    await set('period_close_days', 0);
    // In force since before the week, as on the live server: a week is settled with the settings at its end.
    await q("INSERT INTO agency_settings (key, value, reason, created_at) SELECT key, value, reason, now() - interval '40 days' FROM agency_settings");

    const P = ok(await admin.post('/api/admin/agency/create', { name: `Üst ${rnd(3)}`, owner: pOwner.id })).agency;
    const B = ok(await admin.post('/api/admin/agency/create', { name: `Alt ${rnd(3)}`, owner: bOwner.id, parentId: P.id })).agency;
    const star = await account('Yayıncı', 'Kadın');
    const code = (await q('SELECT code FROM agencies WHERE id = $1', [B.id]))[0].code;
    ok(await star.post('/api/agency/join', { code, method: 'link' }), 'katıl');
    await q("UPDATE agency_streamers SET joined_at = now() - interval '30 days' WHERE streamer_id = $1", [star.id]);
    await q("UPDATE agency_parents SET valid_from = now() - interval '21 days' WHERE agency_id = $1", [B.id]);

    // Friday of the week that ended, whatever day the test runs on.
    const at = new Date(weekStart(new Date()).getTime() - 3 * 86400e3);
    const week = periodOf(at, 'week');
    ok(await admin.post('/api/admin/agency/income', { streamer: star.id, type: 'gift', diamonds: 2000, ref: `t${rnd(8)}`, occurredAt: at.toISOString() }), 'gelir');

    for (const run of ['ilk', 'ikinci']) {
      const out = ok(await admin.post('/api/admin/agency/jobs/run', {}), `${run} çalıştırma`);
      assert.equal(out.failed, undefined, `${run} çalıştırma: ${out.failed}`);
      const rows = await q("SELECT amount, period FROM agency_ledger WHERE agency_id = $1 AND kind = 'difference'", [P.id]);
      // 2.000 × %50 = 1.000 → %5 = 50.
      assert.deepEqual(rows.map((r) => [Number(r.amount), r.period]), [[50, week]], `${run} çalıştırma`);
      assert.equal((await q('SELECT 1 FROM agency_periods WHERE period = $1', [week])).length, 1, 'hafta kapandı');
      const { balances } = ok(await pOwner.get(`/api/agency/payouts?id=${P.id}`));
      assert.deepEqual([balances.available, balances.calculating], [50, 0], `${run} çalıştırma: ödül çekilebilir`);
    }
  });
});
