// Ajans hak edişi → sahibinin hesabı (agency.mjs payouts/self, owners 11 Dec 2026): the owner moves the agency's payable
// diamonds (closed periods) into their own diamonds at once, then withdraws them (or turns them into coins) with the
// rest of their diamonds in one go. Only the owner; a fraction stays payable; open requests and the centre's switch stop it.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ AGENCY_JOBS: '0', ALLOW_TEST_TOPUP: '0' });
const { call, signUp } = h;
const ok = ([st, j], msg = '') => {
  assert.equal(st, 200, `${msg} ${j?.error ?? ''}`);
  return j;
};
const refused = ([st, j], code, msg = '') => {
  assert.equal(st, code, `${msg}: beklenen ${code}, gelen ${st} ${JSON.stringify(j).slice(0, 200)}`);
  return j;
};
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const ref = () => `t${rnd(8)}`;
const closePeriods = async () => {
  for (const { period } of await q('SELECT DISTINCT period FROM agency_ledger')) await q('INSERT INTO agency_periods (period) VALUES ($1) ON CONFLICT DO NOTHING', [period]);
};
async function account(name, gender = null) {
  const s = await signUp(name);
  if (gender) await q('UPDATE users SET gender = $2 WHERE id = $1', [s.user.id, gender]);
  return { id: s.user.id, get: (p) => call('GET', p, null, s.session), post: (p, b) => call('POST', p, b, s.session) };
}
const diamondsOf = async (u) => (await u.get('/api/me'))[1].user.diamonds;

describe('Ajans hak edişi sahibin hesabına', () => {
  let admin, owner, clerk, star, A;

  test('kurulum: %30 ajans, ödeme yetkili personel, 3.999,9 elmas kazanç', async () => {
    [admin, owner, clerk] = await Promise.all(['Merkez', 'Sahip', 'Finansçı'].map((n) => account(n)));
    star = await account('Yayıncı', 'Kadın');
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
    ok(
      await admin.post('/api/admin/agency/settings', {
        key: 'weekly_levels',
        value: { min_active: 1, active_usd: 1, new_weeks: 0, new_level: 'gonul', levels: [{ key: 'gonul', name: 'Gönül', rate: 0.3, from: 0, shown: false }] },
        reason: 'Test',
      }),
    );
    A = ok(await admin.post('/api/admin/agency/create', { name: `Hesaba ${rnd(3)}`, owner: owner.id })).agency;
    const code = (await q('SELECT code FROM agencies WHERE id = $1', [A.id]))[0].code;
    ok(await star.post('/api/agency/join', { code, method: 'link' }));
    ok(await owner.post('/api/agency/staff/set', { id: A.id, user: clerk.id, extra: ['payouts.request', 'reports.commission'] }), 'personel');
    ok(await admin.post('/api/admin/agency/income', { streamer: star.id, type: 'gift', diamonds: 10_000, ref: ref() }), 'gelir');
    ok(await admin.post('/api/admin/agency/income', { streamer: star.id, type: 'gift', diamonds: 3_333, ref: ref() }), 'gelir 2');
  });

  test('dönem kapanmadan olmaz; listede düğmenin bilgisi gelir; yalnız sahip', async () => {
    const d = ok(await owner.get(`/api/agency/payouts?id=${A.id}`));
    assert.deepEqual([d.selfTransfer.on, d.selfTransfer.owner], [true, true]);
    assert.equal(ok(await clerk.get(`/api/agency/payouts?id=${A.id}`)).selfTransfer.owner, false);
    assert.match(refused(await owner.post('/api/agency/payouts/self', { id: A.id, ref: ref() }), 409, 'açık dönem').error, /dönem kapanınca/);
    await closePeriods();
    refused(await clerk.post('/api/agency/payouts/self', { id: A.id, ref: ref() }), 403, 'personel');
  });

  test('sahip aktarır: tam elmas kendi hesabına, küsurat kalır, aynı istek bir kez; kilitsiz', async () => {
    const body = { id: A.id, ref: ref() };
    const r = ok(await owner.post('/api/agency/payouts/self', body));
    assert.deepEqual([r.replay, r.payout.amount, r.payout.status, r.payout.self], [false, 3999, 'paid', true]);
    assert.equal(await diamondsOf(owner), 3999);
    const again = ok(await owner.post('/api/agency/payouts/self', body));
    assert.deepEqual([again.replay, again.payout.id], [true, r.payout.id]);
    assert.equal(await diamondsOf(owner), 3999, 'tekrar gönderilen istek elmas taşımaz');
    const d = ok(await owner.get(`/api/agency/payouts?id=${A.id}`));
    assert.deepEqual([d.balances.available, d.balances.paid], [0.9, 3999]);
    const p = d.payouts.find((x) => x.id === r.payout.id);
    assert.deepEqual([p.status, p.self, p.bank, p.note], ['paid', true, null, 'Ajans sahibinin hesabına aktarıldı']);
    // No money left the app: nothing queued for the panel as a payout now (the withdrawal later is the money).
    assert.equal((await q("SELECT count(*)::int AS n FROM finance_outbox WHERE key = $1", [`agency-payout-${r.payout.id}`]))[0].n, 0);
    assert.equal((await q("SELECT count(*)::int AS n FROM agency_audit WHERE action = 'payout.self'"))[0].n, 1);
    // Free diamonds: no lock on them (a gift's diamonds lock; these don't).
    assert.equal((await q('SELECT count(*)::int AS n FROM diamond_locks WHERE user_id = $1', [owner.id]))[0].n, 0);
  });

  test('açık talep varken olmaz; merkez kapatınca olmaz', async () => {
    refused(await owner.post('/api/agency/payouts/self', { id: A.id, ref: ref() }), 409, 'küsurat');
    ok(await admin.post('/api/admin/agency/settings', { key: 'payout_policy', value: { min_diamonds: 1 }, reason: 'Test' }));
    ok(await admin.post('/api/admin/agency/income', { streamer: star.id, type: 'gift', diamonds: 1000, ref: ref() }));
    await closePeriods();
    const req = ok(await owner.post('/api/agency/payouts/request', { id: A.id, currency: 'TRY', ref: ref() }));
    refused(await owner.post('/api/agency/payouts/self', { id: A.id, ref: ref() }), 409, 'açık talep');
    ok(await owner.post('/api/agency/payouts/cancel', { id: A.id, payoutId: req.payout.id }));
    ok(await admin.post('/api/admin/agency/settings', { key: 'payout_policy', value: { min_diamonds: 1, self_transfer: false }, reason: 'Test' }));
    assert.equal(ok(await owner.get(`/api/agency/payouts?id=${A.id}`)).selfTransfer.on, false);
    refused(await owner.post('/api/agency/payouts/self', { id: A.id, ref: ref() }), 403, 'kapalı');
    ok(await admin.post('/api/admin/agency/settings', { key: 'payout_policy', value: { min_diamonds: 1, self_transfer: true }, reason: 'Test' }));
    ok(await owner.post('/api/agency/payouts/self', { id: A.id, ref: ref() }), 'yeniden açık');
  });
});
