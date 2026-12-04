// A closed agency's last payout (agency.mjs payouts/request) against a real Postgres: the centre closes an agency,
// its earnings stay; once the period closes its owner (and nobody else) asks for what is left, with no minimum, and
// the payout is approved and paid by two different people. A suspended agency still waits.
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

async function account(name, gender = null) {
  const s = await signUp(name);
  if (gender) await q('UPDATE users SET gender = $2 WHERE id = $1', [s.user.id, gender]);
  return { id: s.user.id, session: s.session, get: (p) => call('GET', p, null, s.session), post: (p, b) => call('POST', p, b, s.session) };
}

describe('Kapatılan ajansın son ödemesi', () => {
  let admin, admin2, owner, sOwner, outsider, staffer, C, S;

  test('kurulum: iki ajans, alt limitin altında kazanç; biri kapanır, biri askıya alınır; dönem kapanır', async () => {
    [admin, admin2, owner, sOwner, outsider, staffer] = await Promise.all(['Merkez', 'Merkez İki', 'Sahip', 'Askıdaki sahibi', 'Yabancı', 'Ekip'].map((n) => account(n)));
    await q("UPDATE users SET role = 'admin' WHERE id = ANY($1::uuid[])", [[admin.id, admin2.id]]);
    ok(
      await admin.post('/api/admin/agency/settings', {
        key: 'weekly_levels',
        value: { min_active: 1, active_usd: 1, new_weeks: 0, new_level: 'gonul', levels: [{ key: 'gonul', name: 'Gönül', rate: 0.3, from: 0, shown: false }] },
        reason: 'Test',
      }),
    );
    ok(await admin.post('/api/admin/agency/settings', { key: 'payout_policy', value: { min_diamonds: 1000 }, reason: 'Test' }));
    C = ok(await admin.post('/api/admin/agency/create', { name: `Kapanan ${rnd(3)}`, owner: owner.id })).agency;
    S = ok(await admin.post('/api/admin/agency/create', { name: `Askıdaki ${rnd(3)}`, owner: sOwner.id })).agency;
    // A team member who could ask for payouts while it was open.
    ok(await owner.post('/api/agency/staff/set', { id: C.id, user: staffer.id, extra: ['payouts.request', 'reports.commission'] }));
    for (const [A, name] of [[C, 'Yayıncı'], [S, 'Yayıncı İki']]) {
      const star = await account(name, 'Kadın');
      const code = (await q('SELECT code FROM agencies WHERE id = $1', [A.id]))[0].code;
      ok(await star.post('/api/agency/join', { code, method: 'code' }));
      ok(await admin.post('/api/admin/agency/income', { streamer: star.id, type: 'gift', diamonds: 2000, ref: ref() }), 'gelir');
    }
    ok(await admin.post('/api/admin/agency/status', { id: C.id, status: 'closed', reason: 'Sözleşme bitti' }));
    ok(await admin.post('/api/admin/agency/status', { id: S.id, status: 'suspended', reason: 'İnceleme' }));
    // The period ends (in production the job closes it after its grace days).
    for (const { period } of await q('SELECT DISTINCT period FROM agency_ledger')) await q('INSERT INTO agency_periods (period) VALUES ($1) ON CONFLICT DO NOTHING', [period]);
  });

  test('sahip kapalı ajansını ve kalan kazancını görür', async () => {
    const me = ok(await owner.get('/api/agency/me'));
    assert.deepEqual(me.agencies, [], 'kapalı ajansın ofisi yok');
    assert.deepEqual(
      me.closedAgencies.map((a) => [a.id, a.status, a.available, a.calculating, a.openPayout]),
      [[C.id, 'closed', 600, 0, false]],
    );
    const p = ok(await owner.get(`/api/agency/payouts?id=${C.id}`));
    assert.equal(p.balances.available, 600);
    assert.deepEqual(ok(await outsider.get('/api/agency/me')).closedAgencies, []);
    refused(await outsider.get(`/api/agency/payouts?id=${C.id}`), 403);
  });

  test('yalnız sahibi ister; askıdaki ajans istemez', async () => {
    refused(await outsider.post('/api/agency/payouts/request', { id: C.id, currency: 'USD', ref: ref() }), 403, 'yabancı');
    refused(await staffer.post('/api/agency/payouts/request', { id: C.id, currency: 'USD', ref: ref() }), 403, 'eski ekip');
    refused(await sOwner.post('/api/agency/payouts/request', { id: S.id, currency: 'USD', ref: ref() }), 403, 'askıda');
    assert.equal((await q('SELECT 1 FROM agency_payouts')).length, 0);
  });

  test('son ödeme: alt limit yok, aynı anda iki talepten biri, tekrar aynı cevap, iki kişili onay', async () => {
    const [r1, r2] = [ref(), ref()];
    const both = await Promise.all([r1, r2].map((r) => owner.post('/api/agency/payouts/request', { id: C.id, currency: 'USD', ref: r })));
    assert.deepEqual(both.map(([st]) => st).sort(), [200, 409], 'aynı anda yalnız biri');
    const [, p] = both.find(([st]) => st === 200);
    assert.equal(p.payout.amount, 600, 'alt limitin (1.000) altındaki kalan');
    const used = both[0][0] === 200 ? r1 : r2;
    const replay = ok(await owner.post('/api/agency/payouts/request', { id: C.id, currency: 'USD', ref: used }));
    assert.deepEqual([replay.replay, replay.payout.id], [true, p.payout.id]);
    assert.equal(ok(await owner.get('/api/agency/me')).closedAgencies[0].openPayout, true);

    ok(await admin.post('/api/admin/agency/payouts/decide', { payoutId: p.payout.id, action: 'approve' }), 'onay');
    refused(await admin.post('/api/admin/agency/payouts/decide', { payoutId: p.payout.id, action: 'pay', paymentRef: 'BANKA-K1' }), 403, 'onaylayan ödeyemez');
    ok(await admin2.post('/api/admin/agency/payouts/decide', { payoutId: p.payout.id, action: 'pay', paymentRef: 'BANKA-K1' }), 'ödeme');
    const [row] = await q('SELECT status, amount FROM agency_payouts WHERE id = $1', [p.payout.id]);
    assert.deepEqual([row.status, Number(row.amount)], ['paid', 600]);
    // Nothing left: no closed agency to show, nothing more to ask for.
    assert.deepEqual(ok(await owner.get('/api/agency/me')).closedAgencies, []);
    refused(await owner.post('/api/agency/payouts/request', { id: C.id, currency: 'USD', ref: ref() }), 409, 'ödenecek bir şey yok');
    const [au] = await q("SELECT after FROM agency_audit WHERE action = 'payout.request' AND target_id = $1", [String(p.payout.id)]);
    assert.equal(au.after.closedAgency, true);
  });
});
