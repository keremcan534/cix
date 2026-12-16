// Payoneer ile ödeme on the test server (test coins, PAYONEER_ENV=sandbox: Payoneer's test environment), against the
// stand-in Payoneer (fake-payoneer.mjs). A withdrawal of test coins is never paid: staff may send it to Payoneer's
// test environment without starting it (a trial, "deneme"); Payoneer's "paid" is only recorded, the request stays open
// and a rejection gives the diamonds back. Agency payouts are never sent here.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { fakePayoneer } from './fake-payoneer.mjs';
import { rnd, startApi } from './harness.mjs';

const fake = await fakePayoneer();
const h = startApi({ ...fake.env('sandbox'), AGENCY_JOBS: '0' });
const { call } = h;
const ok = async (p, what = '') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const act = (id, action, who) => call('POST', '/api/admin/withdrawals/payoneer', { id, action }, who.session);
const diamonds = async (who) => (await ok(call('GET', '/api/me', null, who.session))).user.diamonds;

describe('Payoneer deneme ortamı (test jetonlu sunucu)', () => {
  test('deneme gönderimi: talep ödenmiş sayılmaz, reddedilince elmas geri döner', async () => {
    const [admin, admin2] = await Promise.all([h.account('Finans 1', 'admin'), h.account('Finans 2', 'admin')]);
    const ada = await h.account('Yayıncı A');
    await q("UPDATE users SET gender = 'Kadın' WHERE id = $1", [ada.user.id]);
    await h.credit(ada.user.id, 100_000, { currency: 'diamond' });
    const v = (await ok(call('GET', '/api/admin/live-settings', null, admin.session))).v;
    await ok(call('POST', '/api/admin/live-settings', { changes: { payoneer_on: 1 }, reason: 'Payoneer denemesi', baseV: v, confirm: true }, admin.session), 'ayar');
    assert.deepEqual(await ok(call('GET', '/api/payoneer', null, ada.session)), { on: true, sandbox: true, payee: null });

    await ok(call('POST', '/api/payoneer/link', {}, ada.session), 'bağla');
    const [p] = await q("SELECT payee_id FROM payoneer_payees WHERE user_id = $1 AND env = 'sandbox'", [ada.user.id]);
    fake.payees.set(p.payee_id, 'Active');
    assert.equal((await ok(call('POST', '/api/payoneer/refresh', {}, ada.session))).payee.status, 'active');

    const w = (await ok(call('POST', '/api/wallet/withdraw', { diamonds: 10_000, method: 'payoneer', ref: `p${rnd(8)}` }, ada.session), 'talep')).withdrawal;
    const row = async () => (await ok(call('GET', '/api/admin/withdrawals?status=all', null, admin.session))).rows.find((x) => x.id === w.id);
    let r = await row();
    assert.deepEqual([r.startable, r.payoneer.sendable, r.payoneer.deneme], [false, true, true], 'test jetonu: başlatılamaz, deneme gönderilir');
    const s = await ok(act(w.id, 'send', admin), 'deneme gönder');
    assert.deepEqual([s.payoneer.status, s.payoneer.sandbox], ['pending', true]);
    fake.last().status = 'Transferred';
    const c = await ok(act(w.id, 'check', admin2), 'durum');
    assert.deepEqual([c.payoneer.status, c.withdrawal.status], ['paid', 'pending'], 'deneme ödemesi talebi ödenmiş yapmaz');
    r = await row();
    assert.deepEqual([r.payable, r.payoneer.payout.status, r.payoneer.sendable], [false, 'paid', false]);
    assert.equal(Number((await q("SELECT count(*) AS n FROM finance_log WHERE action = 'withdrawal.paid'"))[0].n), 0);

    const before = await diamonds(ada);
    await ok(call('POST', '/api/admin/withdrawals/decide', { id: w.id, approve: false, note: 'Payoneer denemesi bitti' }, admin.session), 'ret');
    assert.equal(await diamonds(ada), before + 10_000);
    const o = await ok(call('GET', '/api/admin/payoneer', null, admin.session));
    assert.deepEqual([o.env, o.sandbox, o.canSend], ['sandbox', true, true]);
  });
});
