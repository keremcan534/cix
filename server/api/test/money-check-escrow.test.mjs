// The escrow money checks (money-check.mjs withdrawals, bonds, payouts): money a request holds and then pays on or
// gives back. Each is first made through the API and found clean, then broken by hand in this throwaway database in
// a way the older checks can't see (every balance, ledger chain and coin lot still adds up), and the check must name
// exactly the broken rows, in its full form and in the hourly window's. A server like production (no play money), so
// a withdrawal is paid and an agency asks for a payout. This file breaks the money on purpose: the harness's own
// check after it is off.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { checkMoney } from '../money-check.mjs';
import { rnd, startApi } from './harness.mjs';

const h = startApi({ ALLOW_DEV_AUTH: undefined, ALLOW_TEST_TOPUP: '0', LOCK_DAYS_STORE: '0', AGENCY_JOBS: '0' }, { moneyCheck: 'bu dosya emanet paranın kayıtlarını bilerek bozar' });
const { call } = h;
const q = async (sql, args = []) => (await h.sql.query(sql, args)).rows;
const ok = async (p, what = '') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what} ${j?.error ?? ''}`);
  return j;
};
const ref = () => `e${rnd(8)}`;

/** The ids the check flags now: its full form, and the hourly form over everything (after the epoch) agrees. */
async function flagged(code, key = 'id') {
  const full = (await checkMoney(h.sql, { only: [code] }))[0];
  const ids = (full?.rows ?? []).map((r) => r[key]).sort();
  const hourly = (await checkMoney(h.sql, { only: [code], after: new Date(0) }))[0];
  assert.deepEqual((hourly?.rows ?? []).map((r) => r[key]).sort(), ids, `${code}: saatlik denetim aynı satırları bulur`);
  // Nothing else broke: the older checks still pass, so only the new one sees it.
  assert.deepEqual(await checkMoney(h.sql, { only: ['balance', 'chain', 'lots', 'moved', 'gifts', 'paid'] }), [], 'eski denetimler temiz');
  return ids;
}

let admin, admin2;

describe('Emanet para denetimleri', () => {
  test('para çekme: tutulan elmas bir kez alınır, iptal ya da retle bir kez döner, ödenende dönmez', async () => {
    [admin, admin2] = await Promise.all([h.account('Yönetici', 'admin'), h.account('Yönetici İki', 'admin')]);
    const [p1, p2, p3] = await Promise.all(['Bir', 'İki', 'Üç'].map((n) => h.account(`Yayıncı ${n}`)));
    await q("UPDATE users SET gender = 'Kadın' WHERE id = ANY($1::uuid[])", [[p1, p2, p3].map((p) => p.user.id)]);
    for (const p of [p1, p2, p3]) await h.credit(p.user.id, 100_000, { currency: 'diamond' });
    const ask = (p) => ok(call('POST', '/api/wallet/withdraw', { diamonds: 20_000, method: 'other', details: { holder: 'Ada Yılmaz', account: `hesap ${rnd(4)}` }, ref: ref() }, p.session), 'çekim');
    const w1 = (await ask(p1)).withdrawal;
    const w2 = (await ask(p2)).withdrawal;
    const w3 = (await ask(p3)).withdrawal;
    await ok(call('POST', '/api/wallet/withdrawals/cancel', { id: w2.id }, p2.session), 'iptal');
    await ok(call('POST', '/api/admin/withdrawals/start', { id: w3.id }, admin.session), 'ödemeye başla');
    // Two people (withdraw_two_person): another admin marks it paid.
    await ok(call('POST', '/api/admin/withdrawals/decide', { id: w3.id, approve: true, note: 'Havale yapıldı' }, admin2.session), 'ödendi');
    assert.deepEqual(await flagged('withdrawals'), [], 'bekleyen, iptal ve ödenen talep temiz');

    // Rejected by hand without its diamonds back.
    await q("UPDATE withdrawals SET status = 'rejected', decided_at = now() WHERE id = $1", [w1.id]);
    assert.deepEqual(await flagged('withdrawals'), [w1.id]);
    // The cancelled one gives back a second time under another ref: every balance still adds up.
    await h.credit(p2.user.id, 20_000, { currency: 'diamond', ref: `wd-iade-${rnd(4)}`, detail: { withdrawal: w2.id } });
    // The paid one gives its diamonds back too.
    await h.credit(p3.user.id, 20_000, { currency: 'diamond', ref: `wd:${w3.id}:return`, detail: { withdrawal: w3.id } });
    assert.deepEqual(await flagged('withdrawals'), [w1.id, w2.id, w3.id].sort());
    const row = (await checkMoney(h.sql, { only: ['withdrawals'] }))[0].rows.find((r) => r.id === w2.id);
    assert.deepEqual([row.status, row.taken, row.back, row.net], ['cancelled', 20_000, 20_000, 20_000], 'iptalde iki kez geri verilen elmas');
  });

  test('bağ isteği: tutulan jeton hediye olur ya da bir kez döner, bekleyende ikisi de olmaz', async () => {
    const [a, b, c, d, e] = await Promise.all(['A', 'B', 'C', 'D', 'E'].map((n) => h.account(`Bağ ${n}`)));
    await h.credit(a.user.id, 20_000, { channel: 'google' });
    const ask = async (to) => (await ok(call('POST', '/api/bonds/request', { to: to.user.id, kind: 'kanka', ref: ref() }, a.session), 'bağ isteği')).bond.id;
    const pending = await ask(b);
    const refused = await ask(c);
    const accepted = await ask(d);
    const withdrawn = await ask(e);
    await ok(call('POST', '/api/bonds/respond', { id: refused, accept: false }, c.session), 'ret');
    await ok(call('POST', '/api/bonds/respond', { id: accepted, accept: true }, d.session), 'kabul');
    await ok(call('POST', '/api/bonds/withdraw', { id: withdrawn }, a.session), 'geri alma');
    assert.deepEqual(await flagged('bonds'), [], 'bekleyen, reddedilen, kabul edilen ve geri alınan bağ temiz');

    // Refused by hand while it still holds the coins.
    await q("UPDATE bonds SET status = 'refused', ended_at = now() WHERE id = $1", [pending]);
    // Accepted, and its coins also come back to the requester.
    const [held] = await q('SELECT held_coins FROM bonds WHERE id = $1', [accepted]);
    await h.credit(a.user.id, Number(held.held_coins), { channel: 'google', ref: `bond:${accepted}:iade` });
    // Withdrawn (coins back), then made active as if accepted after all.
    await q("UPDATE bonds SET status = 'active', accepted_at = now() WHERE id = $1", [withdrawn]);
    // Says it holds more than the request took.
    await q('UPDATE bonds SET held_coins = held_coins + 1 WHERE id = $1', [refused]);
    assert.deepEqual(await flagged('bonds'), [pending, refused, accepted, withdrawn].sort((x, y) => x - y));
  });

  test('ajans ödemesi: ayırdığı kazanç tutarına eşit, iptal edilen hepsini bırakır', async () => {
    const [owner, streamer] = await Promise.all([h.account('Ajans Sahibi'), h.account('Ajans Yayıncısı')]);
    const agency = (await ok(call('POST', '/api/admin/agency/create', { name: `Emanet Ajans ${rnd(3)}`, owner: owner.user.id }, admin.session), 'ajans')).agency;
    await q("UPDATE agencies SET status = 'approved' WHERE id = $1", [agency.id]);
    await q("INSERT INTO agency_streamers (streamer_id, agency_id, method) VALUES ($1, $2, 'admin')", [streamer.user.id, agency.id]);
    const earn = () => ok(call('POST', '/api/admin/agency/income', { streamer: streamer.user.id, type: 'gift', diamonds: 100_000, ref: ref() }, admin.session), 'gelir');
    const close = async () => {
      for (const { period } of await q('SELECT DISTINCT period FROM agency_ledger WHERE agency_id = $1', [agency.id])) await q('INSERT INTO agency_periods (period) VALUES ($1) ON CONFLICT DO NOTHING', [period]);
    };
    const request = async () => (await ok(call('POST', '/api/agency/payouts/request', { id: agency.id, currency: 'USD', ref: ref() }, owner.session), 'ödeme talebi')).payout.id;
    await earn();
    await close();
    const cancelled = await request();
    await ok(call('POST', '/api/agency/payouts/cancel', { id: agency.id, payoutId: cancelled }, owner.session), 'iptal');
    const open = await request();
    await ok(call('POST', '/api/admin/agency/payouts/decide', { payoutId: open, action: 'approve' }, admin.session), 'onay');
    assert.deepEqual(await flagged('payouts'), [], 'iptal edilen ve onaylanan ödeme temiz');

    // The cancelled payout claims rows again; the open one lets its rows go (and a later request could take them).
    await q('UPDATE agency_ledger SET payout_id = $2 WHERE payout_id = $1', [open, cancelled]);
    assert.deepEqual(await flagged('payouts'), [cancelled, open].sort((x, y) => x - y));
    const rows = (await checkMoney(h.sql, { only: ['payouts'] }))[0].rows;
    assert.deepEqual(rows.find((r) => r.id === open).claimed, 0, 'açık ödemenin satırı kalmadı');
    // Set right again, then marked cancelled by hand while it still claims them.
    await q('UPDATE agency_ledger SET payout_id = $2 WHERE payout_id = $1', [cancelled, open]);
    assert.deepEqual(await flagged('payouts'), []);
    await q("UPDATE agency_payouts SET status = 'cancelled' WHERE id = $1", [open]);
    assert.deepEqual(await flagged('payouts'), [open]);
  });
});
