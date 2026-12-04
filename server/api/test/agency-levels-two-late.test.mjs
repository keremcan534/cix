// Two late incomes (calculated after their week settled) brought in by one assistant: reversing another income of
// that week corrects each of them on its own (agency-levels.mjs takeBack perCommission), the assistant's wallet
// moves once per income (its ref names the income), and reversing one of them later takes back only its own part.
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

const agencySum = async (id) => num((await q('SELECT coalesce(sum(amount), 0) AS n FROM agency_ledger WHERE agency_id = $1', [id]))[0].n);
const assistantSum = async (userId) => num((await q('SELECT coalesce(sum(amount), 0) AS n FROM agency_assistant_ledger WHERE user_id = $1', [userId]))[0].n);
const diamondsOf = async (id) => num((await q('SELECT diamonds FROM users WHERE id = $1', [id]))[0].diamonds);


describe('iki geç gelir, aynı asistan', () => {
  test('başka gelirin ters kaydı ikisini ayrı düzeltir; birinin ters kaydı yalnız kendi payını alır', async () => {
    const admin = await account('Merkez', null);
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
    ok(await admin.post('/api/admin/agency/settings', { key: 'weekly_levels', value: { min_active: 1, active_usd: 1, new_weeks: 0, new_level: 'gonul',
      levels: [ { key: 'gonul', name: 'Gönül', rate: 0.3, from: 0, shown: false }, { key: 'ust', name: 'Üst', rate: 0.5, from: 10_000, shown: true }, { key: 'zirve', name: 'Zirve', rate: 0.6, from: 500_000, shown: true } ] }, reason: 'Test' }));
    const income = async (who, diamonds) => ok(await admin.post('/api/admin/agency/income', { streamer: who.id, type: 'gift', diamonds, ref: ref() }), 'gelir').commission;
    const owner4 = await account('Sahip Dört', null);
    const M = ok(await admin.post('/api/admin/agency/create', { name: `Asistanlı ${rnd(3)}`, owner: owner4.id })).agency;
    const code4 = (await q('SELECT code FROM agencies WHERE id = $1', [M.id]))[0].code;
    const mHelper = await account('Asistan İki');
    ok(await mHelper.post('/api/agency/join', { code: code4, method: 'code' }));
    let H2 = ok(await owner4.post('/api/agency/assistants/add', { id: M.id, user: mHelper.id, pct: 50 })).assistant;
    H2 = ok(await mHelper.post('/api/agency/assistants/offer/answer', { assistantId: H2.id, answer: 'accept' })).assistant;
    const m2 = await account('Me İki');
    const m1 = await account('Me Bir');
    ok(await m1.post('/api/agency/join', { code: H2.code, method: 'code' }));
    ok(await m2.post('/api/agency/join', { code: code4, method: 'code' }));
    await income(m1, 20_000);
    const mFake = await income(m2, 600_000);
    ok(await admin.post('/api/admin/agency/levels/run', { at: new Date(Date.now() + 7 * 86400e3).toISOString() }));
    const late1 = await income(m1, 3_000);
    await income(m1, 4_000);
    // Zirve (60 %): m1's 27.000 → 16.200, half of it the assistant's.
    assert.deepEqual([await assistantSum(mHelper.id), await diamondsOf(mHelper.id)], [8_100, 8_100]);
    const r = ok(await admin.post('/api/admin/agency/commissions/reverse', { commissionId: mFake.id, reason: 'Sahte gelir' }), 'ters kayıt');
    // Üst (50 %): 27.000 → 13.500, half each; the two late incomes corrected one by one.
    assert.deepEqual([r.week.rateAfter, r.week.late, r.week.lateIncomes], [0.5, -700, 2]);
    assert.deepEqual([await agencySum(M.id), await assistantSum(mHelper.id), await diamondsOf(mHelper.id)], [6_750, 6_750, 6_750]);
    // One late income reversed: its 1.800 and its −300 correction come back, half each (24.000 × 50 % ÷ 2).
    ok(await admin.post('/api/admin/agency/commissions/reverse', { commissionId: late1.id, reason: 'O da hatalı' }), 'geç gelirin ters kaydı');
    assert.deepEqual([await agencySum(M.id), await assistantSum(mHelper.id), await diamondsOf(mHelper.id)], [6_000, 6_000, 6_000]);
  });
});
