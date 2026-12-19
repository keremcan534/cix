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
      ok(await star.post('/api/agency/join', { code, method: 'link' }));
      ok(await admin.post('/api/admin/agency/income', { streamer: star.id, type: 'gift', diamonds: 2000, ref: ref() }), 'gelir');
    }
    ok(await admin.post('/api/admin/agency/status', { id: C.id, status: 'closed', reason: 'Sözleşme bitti' }));
    ok(await admin.post('/api/admin/agency/status', { id: S.id, status: 'suspended', reason: 'İnceleme' }));
    // The panel's Kapananlar list: when and why; an agency that is not closed has neither.
    const shut = ok(await admin.get('/api/admin/agency/list?status=closed')).agencies.find((x) => x.id === C.id);
    assert.equal(shut.closeReason, 'Sözleşme bitti');
    assert.ok(shut.closedAt);
    const held = ok(await admin.get('/api/admin/agency/list?status=suspended')).agencies.find((x) => x.id === S.id);
    assert.deepEqual([held.closedAt, held.closeReason], [null, null]);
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

  test('kapatılan ajansın sonradan geri alınan kazancı son ödemeden düşülür; talepten sonra gelen geri alım onayı durdurur', async () => {
    const dOwner = await account('Dördüncü sahip');
    const D = ok(await admin.post('/api/admin/agency/create', { name: `Sahte ${rnd(3)}`, owner: dOwner.id })).agency;
    const star = await account('Yayıncı Üç', 'Kadın');
    const code = (await q('SELECT code FROM agencies WHERE id = $1', [D.id]))[0].code;
    ok(await star.post('/api/agency/join', { code, method: 'link' }));
    // Three incomes in the month the setup closed (600 + 300 + 300 at 30 %).
    const ks = [];
    for (const diamonds of [2000, 1000, 1000]) ks.push(ok(await admin.post('/api/admin/agency/income', { streamer: star.id, type: 'gift', diamonds, ref: ref() }), 'gelir').commission);
    ok(await admin.post('/api/admin/agency/status', { id: D.id, status: 'closed', reason: 'Sahte gelir' }));
    // From now on weekly periods: the reversals land in this week's period, still open.
    ok(await admin.post('/api/admin/agency/settings', { key: 'commission_period', value: 'week', reason: 'Test' }));
    ok(await admin.post('/api/admin/agency/commissions/reverse', { commissionId: ks[1].id, reason: 'Sahte gelir' }));
    const me = ok(await dOwner.get('/api/agency/me')).closedAgencies[0];
    assert.deepEqual([me.available, me.calculating], [1200, -300]);
    // The request nets the open period's −300 in: 900, not 1.200.
    const p1 = ok(await dOwner.post('/api/agency/payouts/request', { id: D.id, currency: 'USD', ref: ref() })).payout;
    assert.equal(p1.amount, 900);
    assert.deepEqual(ok(await dOwner.get(`/api/agency/payouts?id=${D.id}`)).balances.calculating, 0);
    // Another reversal while it waits: neither approved nor paid as asked.
    ok(await admin.post('/api/admin/agency/commissions/reverse', { commissionId: ks[2].id, reason: 'Sahte gelir' }));
    const debt = refused(await admin.post('/api/admin/agency/payouts/decide', { payoutId: p1.id, action: 'approve' }), 409, 'geri alım var');
    assert.deepEqual([debt.code, debt.debt], ['closed_agency_debt', -300]);
    ok(await admin.post('/api/admin/agency/payouts/decide', { payoutId: p1.id, action: 'reject', note: 'Geri alım düşülsün' }));
    const p2 = ok(await dOwner.post('/api/agency/payouts/request', { id: D.id, currency: 'USD', ref: ref() })).payout;
    assert.equal(p2.amount, 600, 'yalnız gerçek gelir');
    ok(await admin.post('/api/admin/agency/payouts/decide', { payoutId: p2.id, action: 'approve' }));
    ok(await admin2.post('/api/admin/agency/payouts/decide', { payoutId: p2.id, action: 'pay', paymentRef: 'BANKA-K2' }));
    const b = ok(await dOwner.get(`/api/agency/payouts?id=${D.id}`)).balances;
    assert.deepEqual([b.available, b.calculating, b.paid], [0, 0, 600]);
    // Everything netted to nothing: a request with only reversals left is refused.
    refused(await dOwner.post('/api/agency/payouts/request', { id: D.id, currency: 'USD', ref: ref() }), 409, 'kalmadı');
    ok(await admin.post('/api/admin/agency/settings', { key: 'commission_period', value: 'month', reason: 'Test' }));
  });
});
