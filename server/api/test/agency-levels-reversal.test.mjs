// Ajans seviyeleri and the centre's reversal (agency-levels.mjs, agency-lib.mjs weekNumbers) against a real Postgres: a
// commission the centre reversed during the week counts neither for the week's level nor for its level difference.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ AGENCY_JOBS: '0', ALLOW_TEST_TOPUP: '0', AGENCY_LEVELS_TEST_CLOCK: '1' });
const { call, signUp } = h;
const ok = ([st, j], msg = '') => {
  assert.equal(st, 200, `${msg} ${j?.error ?? ''}`);
  return j;
};
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const num = Number;
const ref = () => `t${rnd(8)}`;

async function account(name, gender = 'Kadın') {
  const s = await signUp(name);
  if (gender) await q('UPDATE users SET gender = $2 WHERE id = $1', [s.user.id, gender]);
  return { id: s.user.id, session: s.session, get: (p) => call('GET', p, null, s.session), post: (p, b) => call('POST', p, b, s.session) };
}

describe('Haftalık seviye: ters kaydı yapılan komisyon', () => {
  test('ters kaydı yapılan komisyon seviyeye ve seviye farkına sayılmaz', async () => {
    const admin = await account('Merkez', null);
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
    const owner = await account('Sahip', null);
    const [s1, s2] = [await account('Yayıncı Bir'), await account('Yayıncı İki')];
    ok(
      await admin.post('/api/admin/agency/settings', {
        key: 'weekly_levels',
        value: {
          min_active: 1,
          active_usd: 1,
          new_weeks: 0,
          new_level: 'gonul',
          levels: [
            { key: 'gonul', name: 'Gönül', rate: 0.3, from: 0, shown: false },
            { key: 'ust', name: 'Üst', rate: 0.5, from: 10_000, shown: true },
            { key: 'zirve', name: 'Zirve', rate: 0.6, from: 500_000, shown: true },
          ],
        },
        reason: 'Test',
      }),
    );
    const A = ok(await admin.post('/api/admin/agency/create', { name: `Ters ${rnd(3)}`, owner: owner.id })).agency;
    const code = (await q('SELECT code FROM agencies WHERE id = $1', [A.id]))[0].code;
    for (const s of [s1, s2]) ok(await s.post('/api/agency/join', { code, method: 'link' }));
    const income = async (who, diamonds) => ok(await admin.post('/api/admin/agency/income', { streamer: who.id, type: 'gift', diamonds, ref: ref() }), 'gelir');
    await income(s1, 12_000);
    const bad = (await income(s2, 1_000_000)).commission;
    ok(await admin.post('/api/admin/agency/commissions/reverse', { commissionId: bad.id, reason: 'Sahte gelir' }), 'ters kayıt');
    const v = ok(await owner.get(`/api/agency/overview?id=${A.id}`)).level;
    assert.deepEqual([v.base, v.active, v.level.name], [12_000, 1, 'Üst'], 'ters kaydı yapılan 1.000.000 sayılmaz');
    ok(await admin.post('/api/admin/agency/levels/run', { at: new Date(Date.now() + 7 * 86400e3).toISOString() }));
    const [w] = await q('SELECT level_key, base, active, adjustment FROM agency_level_weeks WHERE agency_id = $1', [A.id]);
    assert.deepEqual([w.level_key, num(w.base), w.active, num(w.adjustment)], ['ust', 12_000, 1, 2_400], 'fark yalnız s1: 12.000 × %20');
    const rows = await q("SELECT amount FROM agency_ledger WHERE agency_id = $1 AND kind = 'level'", [A.id]);
    assert.deepEqual(rows.map((r) => num(r.amount)), [2_400]);
  });
});
