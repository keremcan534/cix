// Nobody decides their own payout (panel#7, the app's side): Finance Control sends each staff member's own app
// accounts as appUsers in X-Panel-User, and the app refuses them a withdrawal of one of those accounts, and a payout,
// adjustment or recorded income of an agency one of them owns, works in or streams in. An agency payout also re-checks
// the owner's account for a live ban, as a withdrawal's start does (withdraw.mjs account_banned, force with a note).
// Real money only here (ALLOW_TEST_TOPUP=0): play money would refuse every payout before these checks matter.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const KEY = 'k'.repeat(64);
const h = startApi({ PANEL_API_KEY: KEY, ALLOW_TEST_TOPUP: '0', AGENCY_JOBS: '0', LOCK_DAYS_STORE: '0' });
const { call } = h;
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const ok = ([st, j], msg = '') => {
  assert.equal(st, 200, `${msg} ${j?.error ?? ''}`);
  return j;
};
const WHO = { id: 31, email: 'ayse@panel.test', name: 'Ayşe Finans', role: 'finance_manager' };
const OTHER = { id: 32, email: 'mert@panel.test', name: 'Mert Finans', role: 'finance_manager' };
const user = (who) => Buffer.from(JSON.stringify(who)).toString('base64url');
async function panel(method, path, body, who = OTHER) {
  const r = await fetch(h.base + path, {
    method,
    headers: { 'content-type': 'application/json', 'x-panel-key': KEY, 'x-panel-user': user(who) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return [r.status, await r.json()];
}
const host = async (name) => {
  const a = await h.account(name);
  await q("UPDATE users SET gender = 'Kadın' WHERE id = $1", [a.user.id]);
  await h.credit(a.user.id, 200_000, { currency: 'diamond' });
  return a;
};
let admin;
/** An agency of `owner` (approved) with `streamer` in it and one payout `owner` asked for. */
async function agencyWithPayout(owner, streamer) {
  const A = ok(await call('POST', '/api/admin/agency/create', { name: `Ajans ${rnd(4)}`, owner: owner.user.id }, admin.session), 'ajans').agency;
  if (streamer) await q("INSERT INTO agency_streamers (streamer_id, agency_id, method) VALUES ($1, $2, 'admin')", [streamer.user.id, A.id]);
  const [p] = await q("INSERT INTO agency_payouts (agency_id, ref, amount, usd, currency, requested_by) VALUES ($1, $2, 5000, 5, 'USD', $3) RETURNING id", [A.id, `r${rnd(6)}`, owner.user.id]);
  // The earnings it pays, claimed by it as a real request does (money-check.mjs `payouts`).
  await q("INSERT INTO agency_ledger (agency_id, kind, amount, ref, period, payout_id) VALUES ($1, 'direct', 5000, $2, '2026-11', $3)", [A.id, `t${rnd(8)}`, p.id]);
  return { A, payoutId: Number(p.id) };
}

describe('panel#7: kimse kendi ödemesine karar veremez', () => {
  test('hazırlık', async () => {
    admin = await h.account('Yönetici', 'admin');
  });

  test('çekim: panel kullanıcısının kendi uygulama hesabının talebi ödemeye alınmaz, karara bağlanmaz', async () => {
    const ada = await host('Ada');
    const w = ok(await call('POST', '/api/wallet/withdraw', { diamonds: 50_000, method: 'iban', details: { holder: 'Ada Yılmaz', account: 'DE89 3704 0044 0532 0130 00' }, ref: `w${rnd(8)}` }, ada.session)).withdrawal;
    // The panel sends lower-case ids; anything else in the list is left out, and the header is still read.
    const MINE = { ...WHO, appUsers: [ada.user.id.toUpperCase(), 'bir-hesap-degil', 5, null] };
    const [st, j] = await panel('POST', '/api/admin/withdrawals/start', { id: w.id }, MINE);
    assert.deepEqual([st, j.code], [409, 'own_account'], j.error);
    assert.match(j.error, /Kendi talebine karar veremezsin/);
    const [rs, rj] = await panel('POST', '/api/admin/withdrawals/decide', { id: w.id, approve: false, note: 'Deneme' }, MINE);
    assert.deepEqual([rs, rj.code], [409, 'own_account']);
    const [row] = await q('SELECT status, processing_at FROM withdrawals WHERE id = $1', [w.id]);
    assert.deepEqual([row.status, row.processing_at], ['pending', null], 'hiçbir şey değişmedi');
    // The refusal is audited with the panel user's own accounts as the app read them.
    const [a] = await q("SELECT detail FROM audit_events WHERE action = 'panel.request' AND detail->>'path' = '/api/admin/withdrawals/decide' ORDER BY id DESC LIMIT 1");
    assert.equal(a.detail.status, 409);
    assert.deepEqual(a.detail.panelUser.appUsers, [ada.user.id]);
    // A broken list counts as none: such a panel user is like any other.
    assert.equal((await panel('GET', '/api/admin/withdrawals?status=pending', undefined, { ...WHO, appUsers: 'bozuk' }))[0], 200);
    // Someone else decides it.
    ok(await panel('POST', '/api/admin/withdrawals/start', { id: w.id }), 'başkası ödemeye alır');
    // Two people (withdraw_two_person): the panel user who started it can't mark it paid; a second one does.
    const [ss, sj] = await panel('POST', '/api/admin/withdrawals/decide', { id: w.id, approve: true, note: 'Havale yapıldı' });
    assert.deepEqual([ss, sj.code], [409, 'same_actor'], sj.error);
    ok(await panel('POST', '/api/admin/withdrawals/decide', { id: w.id, approve: true, note: 'Havale yapıldı' }, WHO), 'başkası öder');
  });

  test('ajans: sahibi, yayıncısı ya da çalışanı olduğu ajansın ödemesine, düzeltmesine, gelirine karar veremez', async () => {
    const [owner, streamer, staff] = await Promise.all([h.account('Ajans Sahibi'), h.account('Yayıncı'), h.account('Ajans Personeli')]);
    await q("UPDATE users SET gender = 'Kadın' WHERE id = $1", [streamer.user.id]);
    const { A, payoutId } = await agencyWithPayout(owner, streamer);
    await q('INSERT INTO staff_assignments (user_id, agency_id) VALUES ($1, $2)', [staff.user.id, A.id]);
    const as = (acct) => ({ ...WHO, appUsers: [acct.user.id] });

    // The payout: asked for by the owner's account, and of an agency the streamer and the staff member are in.
    let [st, j] = await panel('POST', '/api/admin/agency/payouts/decide', { payoutId, action: 'approve' }, as(owner));
    assert.deepEqual([st, j.code], [409, 'own_account'], j.error);
    for (const acct of [streamer, staff]) {
      [st, j] = await panel('POST', '/api/admin/agency/payouts/decide', { payoutId, action: 'approve' }, as(acct));
      assert.deepEqual([st, j.code], [409, 'own_agency'], j.error);
      assert.match(j.error, /Kendi ajansının parasına karar veremezsin/);
    }
    [st, j] = await panel('POST', '/api/admin/agency/payouts/decide', { payoutId, action: 'reject', note: 'Kendi ajansım' }, as(streamer));
    assert.deepEqual([st, j.code], [409, 'own_agency']);
    assert.equal((await q('SELECT status FROM agency_payouts WHERE id = $1', [payoutId]))[0].status, 'pending');

    // A commission adjustment of that agency, and an income recorded for its streamer (or for one's own account).
    const adjust = (who) => panel('POST', '/api/admin/agency/adjust', { agencyId: A.id, amount: 1000, ref: `a${rnd(8)}`, reason: 'Kampanya düzeltmesi' }, who);
    [st, j] = await adjust(as(owner));
    assert.deepEqual([st, j.code], [409, 'own_agency']);
    const income = (who) => panel('POST', '/api/admin/agency/income', { streamer: streamer.user.id, type: 'task_reward', diamonds: 10_000, ref: `i${rnd(8)}` }, who);
    [st, j] = await income(as(streamer));
    assert.deepEqual([st, j.code], [409, 'own_account']);
    [st, j] = await income(as(owner));
    assert.deepEqual([st, j.code], [409, 'own_agency']);
    assert.equal((await q("SELECT count(*)::int AS n FROM agency_ledger WHERE agency_id = $1 AND kind = 'adjustment'", [A.id]))[0].n, 0);
    assert.equal((await q("SELECT count(*)::int AS n FROM income_events WHERE streamer_id = $1 AND source_ref LIKE 'manual:%'", [streamer.user.id]))[0].n, 0);

    // Another staff member (none of these accounts) decides all of it.
    ok(await adjust(OTHER), 'düzeltme');
    ok(await income(OTHER), 'gelir');
    ok(await panel('POST', '/api/admin/agency/payouts/decide', { payoutId, action: 'approve' }), 'onay');
    assert.equal((await q('SELECT status FROM agency_payouts WHERE id = $1', [payoutId]))[0].status, 'ready');
  });

  test('ajans ödemesi: sahibinin hesabı banlıysa onaylanmaz ve ödenmez; yalnız nedeni yazılarak', async () => {
    const owner = await h.account('Banlı Sahip');
    const { payoutId } = await agencyWithPayout(owner, null);
    ok(await call('POST', '/api/admin/sanctions', { user: owner.user.id, type: 'account_ban', minutes: 1440, reason: 'spam', description: 'Dolandırıcılık şüphesi' }, admin.session), 'ban');
    const listed = ok(await panel('GET', '/api/admin/agency/payouts?status=pending')).payouts.find((p) => p.id === payoutId);
    assert.equal(listed.banned?.type, 'account_ban', 'personel banı görür');

    let [st, j] = await panel('POST', '/api/admin/agency/payouts/decide', { payoutId, action: 'approve' }, WHO);
    assert.deepEqual([st, j.code], [409, 'account_banned'], j.error);
    assert.match(j.error, /banlı.*Parayı gönderme/);
    assert.equal((await panel('POST', '/api/admin/agency/payouts/decide', { payoutId, action: 'approve', force: true }, WHO))[0], 400, 'nedeni yazılmadan olmaz');
    ok(await panel('POST', '/api/admin/agency/payouts/decide', { payoutId, action: 'approve', force: true, note: 'Ban sohbetten; kazancı ödenir' }, WHO), 'yine de onay');

    // Paying (the second person) checks again.
    [st, j] = await panel('POST', '/api/admin/agency/payouts/decide', { payoutId, action: 'pay', paymentRef: `BANKA-${rnd(6)}` });
    assert.deepEqual([st, j.code], [409, 'account_banned']);
    ok(await panel('POST', '/api/admin/agency/payouts/decide', { payoutId, action: 'pay', paymentRef: `BANKA-${rnd(6)}`, force: true, note: 'Onaylı ödeme gönderildi' }), 'yine de ödendi');
    assert.equal((await q('SELECT status FROM agency_payouts WHERE id = $1', [payoutId]))[0].status, 'paid');
    assert.equal(ok(await panel('GET', '/api/admin/agency/payouts?status=paid')).payouts.find((p) => p.id === payoutId).banned, null, 'kapanan talepte gösterilmez');

    const forced = await q("SELECT actor, detail FROM audit_events WHERE action = 'agency_payout.forced' AND detail->>'payout' = $1 ORDER BY id", [String(payoutId)]);
    assert.deepEqual(
      forced.map((x) => [x.detail.action, x.detail.note, x.detail.banned.type, x.detail.panelUser.id]),
      [
        ['approve', 'Ban sohbetten; kazancı ödenir', 'account_ban', WHO.id],
        ['pay', 'Onaylı ödeme gönderildi', 'account_ban', OTHER.id],
      ],
    );
    const steps = await q("SELECT action, after FROM agency_audit WHERE target_type = 'payout' AND target_id = $1 ORDER BY id", [String(payoutId)]);
    assert.deepEqual(
      steps.map((x) => [x.action, x.after.forced ?? false]),
      [
        ['payout.ready', true],
        ['payout.paid', true],
      ],
    );
  });
});
