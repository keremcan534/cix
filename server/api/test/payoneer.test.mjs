// Payoneer ile ödeme (payoneer.mjs) on a server with real money only, against a stand-in Payoneer (fake-payoneer.mjs,
// PAYONEER_ENV=live): a person links their Payoneer account; staff send a started withdrawal (or an approved agency
// payout) to it; Payoneer's status marks it paid. Two people, the guards of Ödendi, never twice (a lost answer, two
// staffers at once), failures and cancelling, the notifications address, the panel's routes.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { fakePayoneer } from './fake-payoneer.mjs';
import { fakeStores } from './fake-stores.mjs';
import { rnd, startApi } from './harness.mjs';

const stores = await fakeStores();
const fake = await fakePayoneer();
const KEY = 'p'.repeat(64);
const h = startApi({ ...stores.env, ...fake.env('live'), PAYONEER_LOST_MS: '1500', PANEL_API_KEY: KEY, ALLOW_DEV_AUTH: undefined, ALLOW_TEST_TOPUP: '0', LOCK_DAYS_STORE: '0', AGENCY_JOBS: '0' });
const { call } = h;
const ok = async (p, what = '') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const refused = async (p, status, code) => {
  const [st, j] = await p;
  assert.deepEqual([st, j.code], [status, code], j.error);
  return j;
};
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A call from Finance Control as panel user `who` (panel.mjs). */
async function panel(method, path, body, who) {
  const r = await fetch(h.base + path, {
    method,
    headers: { 'content-type': 'application/json', 'x-panel-key': KEY, 'x-panel-user': Buffer.from(JSON.stringify(who)).toString('base64url') },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return [r.status, await r.json()];
}
const FINANCE = { id: 51, email: 'finans@panel.test', name: 'Finans A', role: 'finance_manager', perms: ['app.withdrawals', 'app.payouts'] };

const host = async (name) => {
  const a = await h.account(name);
  await q("UPDATE users SET gender = 'Kadın' WHERE id = $1", [a.user.id]); // streamer-rule.mjs: who may take money out
  await h.credit(a.user.id, 200_000, { currency: 'diamond' });
  return a;
};
const state = (who) => ok(call('GET', '/api/payoneer', null, who.session), 'payoneer');
const link = (who, existing = false) => call('POST', '/api/payoneer/link', { existing }, who.session);
const ask = (who, diamonds = 10_000) => call('POST', '/api/wallet/withdraw', { diamonds, method: 'payoneer', ref: `p${rnd(8)}` }, who.session);
const start = (id, who) => ok(call('POST', '/api/admin/withdrawals/start', { id }, who.session), 'başlat');
const act = (id, action, who) => call('POST', '/api/admin/withdrawals/payoneer', { id, action }, who.session);
const decide = (body, who) => call('POST', '/api/admin/withdrawals/decide', body, who.session);
const row = async (id, who) => (await ok(call('GET', '/api/admin/withdrawals?status=all', null, who.session))).rows.find((x) => x.id === id);
const diamonds = async (who) => (await ok(call('GET', '/api/me', null, who.session))).user.diamonds;
const transfer = async (id) => (await q('SELECT * FROM payoneer_payouts WHERE withdrawal_id = $1 ORDER BY attempt DESC LIMIT 1', [id]))[0];
const notifyUrl = (params) => `${h.base}/api/payoneer/notify?k=${'n'.repeat(40)}${params ? `&${params}` : ''}`;

/** Links `who` and lets Payoneer approve it: their link becomes active. */
async function linked(who) {
  await ok(link(who), 'bağla');
  const [p] = await q("SELECT payee_id FROM payoneer_payees WHERE user_id = $1 AND env = 'live'", [who.user.id]);
  fake.payees.set(p.payee_id, 'Active');
  assert.equal((await ok(call('POST', '/api/payoneer/refresh', {}, who.session))).payee.status, 'active');
  return p.payee_id;
}

let admin, admin2, ada;

describe('Payoneer ile ödeme (gerçek para)', () => {
  test('hazırlık: kapalıyken görünmez, hiçbir şey gönderilmez', async () => {
    [admin, admin2] = await Promise.all([h.account('Finans 1', 'admin'), h.account('Finans 2', 'admin')]);
    ada = await host('Yayıncı A');
    assert.deepEqual(await state(ada), { on: false, sandbox: false, payee: null });
    await refused(link(ada), 409, 'payoneer_off');
    await refused(ask(ada), 409, 'payoneer_not_ready');
    assert.deepEqual((await ok(call('GET', '/api/wallet/withdrawals', null, ada.session))).payoneer, { on: false, sandbox: false, payee: null });
    const o = await ok(call('GET', '/api/admin/payoneer', null, admin.session));
    assert.deepEqual([o.configured, o.on, o.env, o.canSend], [true, false, 'live', false]);
    assert.match(o.why, /Payoneer ile ödeme kapalı/);
    // Switched on in Canlı ayarlar (a critical setting: raising it is asked twice when the rule is on).
    const v = (await ok(call('GET', '/api/admin/live-settings', null, admin.session))).v;
    await ok(call('POST', '/api/admin/live-settings', { changes: { payoneer_on: 1 }, reason: 'Payoneer testi', baseV: v, confirm: true }, admin.session), 'ayar');
    assert.deepEqual(await state(ada), { on: true, sandbox: false, payee: null });
  });

  test('bağlantı: Payoneer kayıt sayfası, onay bekliyor, onaylanınca etkin ve kişiye bildirim', async () => {
    const r = await ok(link(ada, true), 'bağla');
    assert.match(r.url, /^https:\/\/payouts\.sandbox\.payoneer\.com\//);
    assert.equal(r.payee.status, 'pending');
    const sent = fake.links.at(-1);
    assert.equal(sent.already_have_an_account, true);
    assert.match(sent.payee_id, /^sc[0-9a-f]{24}$/);
    assert.ok(!sent.payee_id.includes(ada.user.id.replaceAll('-', '')) && !JSON.stringify(sent).includes(ada.user.id), 'Payoneer hesabın kendi kimliğini görmez');
    // Not finished at Payoneer yet: still waiting, and no Payoneer withdrawal.
    assert.equal((await ok(call('POST', '/api/payoneer/refresh', {}, ada.session))).payee.status, 'pending');
    await refused(ask(ada), 409, 'payoneer_not_ready');
    // Payoneer approves; its notification (the address the panel shows) only nudges: the status is asked again.
    fake.payees.set(sent.payee_id, 'Active');
    const [bad] = [await fetch(`${h.base}/api/payoneer/notify?k=yanlis&PayeeID=${sent.payee_id}`)];
    assert.equal(bad.status, 404);
    assert.equal((await fetch(notifyUrl(`PayeeID=${sent.payee_id}&status=declined`))).status, 200);
    assert.equal((await state(ada)).payee.status, 'active', "bildirimin içi değil Payoneer'in cevabı sayılır");
    const [n] = await q("SELECT title, link FROM team_notices WHERE target = $1 AND ref = $2", [ada.user.id, `payoneer-active:${sent.payee_id}`]);
    assert.deepEqual([n.title, n.link], ['Payoneer hesabın bağlandı', '/yayinci/cek']);
    await refused(link(ada), 409, 'payoneer_linked');
  });

  test('çekim: başlatılmadan gönderilmez; iki kişili onay; Payoneer ödeyince talep kendiliğinden ödenir', async () => {
    const before = await diamonds(ada);
    const w = (await ok(ask(ada), 'talep')).withdrawal;
    assert.equal(w.method, 'payoneer');
    assert.match(w.account, /^Payoneer · sc[0-9a-f]{24}$/);
    assert.equal(await diamonds(ada), before - 10_000);
    const [notice] = await q('SELECT body FROM team_notices WHERE target = $1 AND ref = $2', [ada.user.id, `withdraw:${w.id}`]);
    assert.match(notice.body, /Ödeme hesabı: Payoneer hesabın\./);

    let r = await row(w.id, admin);
    assert.deepEqual([r.payoneer.payee.status, r.payoneer.payout, r.payoneer.sendable, r.payoneer.deneme], ['active', null, false, false]);
    assert.match(r.payoneer.why, /Ödemeye başla/);
    await refused(act(w.id, 'send', admin), 409, 'not_started');

    await start(w.id, admin);
    r = await row(w.id, admin);
    assert.deepEqual([r.payoneer.sendable, r.payable], [false, false]);
    assert.match(r.payoneer.why, /İki kişili onay/);
    await refused(act(w.id, 'send', admin), 409, 'same_actor');
    assert.equal(fake.submits.length, 0, "Payoneer'e hiçbir şey gitmedi");

    r = await row(w.id, admin2);
    assert.equal(r.payoneer.sendable, true);
    const s = await ok(act(w.id, 'send', admin2), 'gönder');
    assert.deepEqual([s.payoneer.status, s.payoneer.attempt, s.payoneer.sandbox, s.payoneer.amount, s.payoneer.currency, s.payoneer.sentBy], ['pending', 1, false, w.usd, 'USD', 'Finans 2']);
    const got = fake.last();
    assert.deepEqual([got.payee_id, got.amount, got.currency, got.client_reference_id], [w.account.slice('Payoneer · '.length), w.usd.toFixed(2), 'USD', s.payoneer.clientRef]);

    // While it is on its way: no hand decision, no second transfer, no Ödendi offered.
    await refused(decide({ id: w.id, approve: true, note: 'elle' }, admin2), 409, 'payoneer_open');
    await refused(decide({ id: w.id, approve: false, note: 'vazgeçtik' }, admin), 409, 'payoneer_open');
    await refused(act(w.id, 'send', admin2), 409, 'payoneer_open');
    r = await row(w.id, admin2);
    assert.deepEqual([r.payable, r.payoneer.sendable, r.payoneer.payout.status, r.payoneer.payout.cancellable], [false, false, 'pending', true]);

    // Payoneer transfers it: asked (Durumu yenile), the request is paid by the sender at the rate fixed at start.
    got.status = 'Transferred';
    const c = await ok(act(w.id, 'check', admin), 'durum');
    assert.deepEqual([c.payoneer.status, c.withdrawal.status], ['paid', 'paid']);
    const [paid] = await q('SELECT status, decided_by, pay_usd_try, processing_usd_try, pay_tl, note FROM withdrawals WHERE id = $1', [w.id]);
    assert.equal(paid.decided_by, admin2.user.id);
    assert.equal(Number(paid.pay_usd_try), Number(paid.processing_usd_try));
    assert.ok(Number(paid.pay_tl) > 0);
    assert.match(paid.note, /Payoneer ile ödendi/);
    const logs = await q('SELECT action, actor, detail FROM finance_log WHERE target = $1 ORDER BY id', [`withdrawal:${w.id}`]);
    assert.deepEqual(
      logs.map((l) => l.action),
      ['withdrawal.start', 'withdrawal.payoneer_send', 'withdrawal.paid', 'withdrawal.payoneer_paid'],
    );
    assert.equal(logs[2].detail.payoneer, s.payoneer.clientRef);
    // A late or repeated answer changes nothing.
    got.status = 'Failed';
    assert.equal((await ok(act(w.id, 'check', admin), 'durum')).payoneer.status, 'paid');
    assert.equal((await transfer(w.id)).status, 'paid');
  });

  test('Payoneer reddederse para gitmez: yeniden gönderilir (yeni referans) ya da reddedilir', async () => {
    const w = (await ok(ask(ada), 'talep')).withdrawal;
    await start(w.id, admin);
    fake.refuse = 'Insufficient balance';
    const s = await ok(act(w.id, 'send', admin2), 'gönder');
    assert.equal(s.payoneer.status, 'failed');
    assert.match(s.payoneer.reason, /Insufficient balance/);
    assert.deepEqual([s.withdrawal.status, s.withdrawal.processing], ['pending', true], 'talep başlatılmış kalır');
    assert.equal((await row(w.id, admin2)).payoneer.sendable, true);

    const again = await ok(act(w.id, 'send', admin2), 'yeniden gönder');
    assert.equal(again.payoneer.attempt, 2);
    assert.notEqual(again.payoneer.clientRef, s.payoneer.clientRef);
    // Payoneer fails it later, with its reason.
    const got = fake.payouts.get(again.payoneer.clientRef);
    Object.assign(got, { status: 'Failed', reasons: [{ description: 'Payee account closed' }] });
    const c = await ok(act(w.id, 'check', admin2), 'durum');
    assert.deepEqual([c.payoneer.status, c.payoneer.reason, c.withdrawal.status], ['failed', 'Payee account closed', 'pending']);
    // Nothing on its way: staff may reject it; the diamonds come back.
    const before = await diamonds(ada);
    await ok(decide({ id: w.id, approve: false, note: 'Payoneer hesabı kapalı' }, admin), 'ret');
    assert.equal(await diamonds(ada), before + 10_000);
  });

  test('cevap gelmezse ikinci kez gönderilmez; Payoneer hiç almadıysa bir süre sonra başarısız sayılır', async () => {
    const w = (await ok(ask(ada), 'talep')).withdrawal;
    await start(w.id, admin);
    // Payoneer took it but the answer came too late: it stays "sending", the reason says not to send again.
    fake.hang = 'taken';
    const s = await ok(act(w.id, 'send', admin2), 'gönder');
    assert.equal(s.payoneer.status, 'sending');
    assert.match(s.payoneer.reason, /yeniden gönderme/);
    await refused(act(w.id, 'send', admin2), 409, 'payoneer_open');
    await refused(decide({ id: w.id, approve: false, note: 'x' }, admin), 409, 'payoneer_open');
    assert.equal((await ok(act(w.id, 'check', admin2), 'durum')).payoneer.status, 'pending');
    // Payoneer's notification names the payout (JSON body): it is asked, and paid.
    fake.payouts.get(s.payoneer.clientRef).status = 'Transferred';
    const n = await fetch(notifyUrl(), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ payout: { client_reference_id: s.payoneer.clientRef, status: 'paid' } }) });
    assert.equal(n.status, 200);
    assert.equal((await transfer(w.id)).status, 'paid');
    assert.equal((await q('SELECT status FROM withdrawals WHERE id = $1', [w.id]))[0].status, 'paid');

    // Payoneer never got it (no answer, no payout there): not failed at once (it may still arrive), only after a while.
    const w2 = (await ok(ask(ada), 'talep 2')).withdrawal;
    await start(w2.id, admin);
    fake.hang = 'lost';
    assert.equal((await ok(act(w2.id, 'send', admin2), 'gönder')).payoneer.status, 'sending');
    assert.equal((await ok(act(w2.id, 'check', admin2), 'durum')).payoneer.status, 'sending');
    await sleep(1600);
    const c = await ok(act(w2.id, 'check', admin2), 'durum');
    assert.equal(c.payoneer.status, 'failed');
    assert.match(c.payoneer.reason, /ulaşmadı/);
    assert.equal((await ok(act(w2.id, 'send', admin2), 'yeniden')).payoneer.attempt, 2);
    fake.last().status = 'Transferred';
    assert.equal((await ok(act(w2.id, 'check', admin2), 'durum')).withdrawal.status, 'paid');
  });

  test("Payoneer'de iptal: yalnız işlenmekte olan; iptal edilince para gitmez", async () => {
    const w = (await ok(ask(ada), 'talep')).withdrawal;
    await start(w.id, admin);
    const s = await ok(act(w.id, 'send', admin2), 'gönder');
    const c = await ok(act(w.id, 'cancel', admin2), 'iptal');
    assert.deepEqual([c.payoneer.status, c.withdrawal.status], ['cancelled', 'pending']);
    assert.equal(fake.payouts.get(s.payoneer.clientRef).status, 'Cancelled');
    await refused(act(w.id, 'cancel', admin2), 409, 'payoneer_not_cancellable');
    const [a] = await q("SELECT actor FROM audit_events WHERE action = 'withdrawal.payoneer_cancel' AND detail->>'clientRef' = $1", [s.payoneer.clientRef]);
    assert.equal(a.actor, admin2.user.id);
    await ok(decide({ id: w.id, approve: false, note: 'iptal edildi' }, admin), 'ret');
  });

  test('iki yetkili aynı anda gönderirse Payoneer’e tek ödeme gider', async () => {
    const admin3 = await h.account('Finans 3', 'admin');
    for (let i = 0; i < 4; i++) {
      const w = (await ok(ask(ada), 'talep')).withdrawal;
      await start(w.id, admin);
      const before = fake.submits.length;
      const res = await Promise.all([act(w.id, 'send', admin2), act(w.id, 'send', admin3)]);
      assert.deepEqual(res.map(([st]) => st).sort(), [200, 409]);
      assert.equal(fake.submits.length, before + 1);
      assert.equal(Number((await q("SELECT count(*) AS n FROM payoneer_payouts WHERE withdrawal_id = $1", [w.id]))[0].n), 1);
      fake.last().status = 'Transferred';
      assert.equal((await ok(act(w.id, 'check', admin3), 'durum')).withdrawal.status, 'paid');
    }
  });

  test('IBAN talebi Payoneer ile gönderilmez; eski yollar değişmedi', async () => {
    const ece = await host('Yayıncı B');
    const w = (await ok(call('POST', '/api/wallet/withdraw', { diamonds: 10_000, method: 'iban', details: { holder: 'Yayıncı B', account: 'DE89 3704 0044 0532 0130 00' }, ref: `p${rnd(8)}` }, ece.session), 'iban')).withdrawal;
    await start(w.id, admin);
    const r = await row(w.id, admin2);
    assert.equal(r.payoneer, undefined, 'yalnız Payoneer taleplerinde alan var');
    assert.equal(r.payable, true);
    await refused(act(w.id, 'send', admin2), 409, 'not_payoneer');
    assert.equal((await ok(decide({ id: w.id, approve: true, note: 'Havale' }, admin2), 'ödendi')).withdrawal.status, 'paid');
  });

  test('ajans ödemesi: onaylanmış ödeme sahibin Payoneer hesabına; onaylayan gönderemez; ödenince kapanır', async () => {
    const owner = await h.account('Ajans Sahibi A');
    const ag = (await q("INSERT INTO agencies (code, name, level, status, owner_id) VALUES ($1, 'Ajans A', 1, 'approved', $2) RETURNING id", [`P${rnd(4).toUpperCase().slice(0, 6)}`, owner.user.id]))[0].id;
    // The payout and the earnings it claims, in one statement (the background money check never sees half).
    const [{ id: pid }] = await q(
      `WITH p AS (INSERT INTO agency_payouts (agency_id, ref, amount, usd, currency, requested_by, status, approved_by, approved_at)
                  VALUES ($1, $2, 5000, 5, 'USD', $3, 'ready', $4, now()) RETURNING id)
       INSERT INTO agency_ledger (agency_id, kind, amount, ref, period, payout_id) SELECT $1, 'direct', 5000, $5, '2026-11', p.id FROM p RETURNING payout_id AS id`,
      [ag, `t${rnd(8)}`, owner.user.id, admin2.user.id, `t${rnd(8)}`],
    );
    const send = (who) => call('POST', '/api/admin/agency/payouts/payoneer', { payoutId: Number(pid), action: 'send' }, who.session);
    const list = async () => (await ok(call('GET', '/api/admin/agency/payouts', null, admin.session))).payouts.find((p) => p.id === Number(pid));
    let p = await list();
    assert.deepEqual([p.payoneer.payee, p.payoneer.sendable], [null, false]);
    assert.match(p.payoneer.why, /sahibinin Payoneer bağlantısı/);
    await refused(send(admin), 409, 'payoneer_not_ready');

    await linked(owner);
    assert.equal((await list()).payoneer.sendable, true);
    const [st] = await send(admin2);
    assert.equal(st, 403, 'onaylayan gönderemez (iki kişili onay)');
    const s = await ok(send(admin), 'gönder');
    assert.deepEqual([s.status, s.payoneer.status, s.payoneer.amount], ['ready', 'pending', 5]);
    assert.match(s.payoneer.clientRef, new RegExp(`^sc-ap${pid}-1-`));
    await refused(call('POST', '/api/admin/agency/payouts/decide', { payoutId: Number(pid), action: 'pay', paymentRef: 'BANKA-1' }, admin.session), 409, 'payoneer_open');
    await refused(call('POST', '/api/admin/agency/payouts/decide', { payoutId: Number(pid), action: 'reject', note: 'x' }, admin.session), 409, 'payoneer_open');

    fake.last().status = 'Transferred';
    const c = await ok(call('POST', '/api/admin/agency/payouts/payoneer', { payoutId: Number(pid), action: 'check' }, admin2.session), 'durum');
    assert.deepEqual([c.status, c.payoneer.status], ['paid', 'paid']);
    const [paid] = await q('SELECT paid_by, payment_ref, pay_tl FROM agency_payouts WHERE id = $1', [pid]);
    assert.deepEqual([paid.paid_by, paid.payment_ref], [admin.user.id, `Payoneer ${s.payoneer.clientRef}`]);
    assert.ok(Number(paid.pay_tl) > 0);
    const [n] = await q("SELECT title FROM agency_notices WHERE agency_id = $1 AND kind = 'payout' ORDER BY id DESC LIMIT 1", [ag]);
    assert.equal(n.title, 'Ödemen yapıldı');
    p = await list();
    assert.deepEqual([p.status, p.payoneer.payout.status, p.payoneer.sendable], ['paid', 'paid', false]);
  });

  test('panel: Payoneer sayfası, iş listesi ve gönderim panelden; sunucu kimlikleri yazılmaz', async () => {
    const o = await ok(panel('GET', '/api/admin/payoneer', undefined, FINANCE), 'panel sayfası');
    assert.deepEqual([o.configured, o.on, o.env, o.sandbox, o.canSend, o.why], [true, true, 'live', false, true, null]);
    assert.deepEqual(o.balance, { amount: 1234.5, currency: 'USD' });
    assert.equal(o.payees.active, 2);
    assert.ok(o.payouts.length >= 8);
    const first = o.payouts.find((p) => p.kind === 'withdrawal');
    assert.equal(first.person.name, 'Yayıncı A');
    assert.match(first.person.publicNo, /^\d+$/);
    assert.ok(!JSON.stringify(o.payouts).includes(ada.user.id), 'kişi kimliği (UUID) yazılmaz');
    // Sent from the panel: the panel's account is the sender (two people still apply).
    const w = (await ok(ask(ada), 'talep')).withdrawal;
    await start(w.id, admin);
    const s = await ok(panel('POST', '/api/admin/withdrawals/payoneer', { id: w.id, action: 'send' }, FINANCE), 'panelden gönder');
    assert.equal(s.payoneer.status, 'pending');
    const [log] = await q("SELECT detail FROM finance_log WHERE action = 'withdrawal.payoneer_send' AND target = $1", [`withdrawal:${w.id}`]);
    assert.equal(log.detail.panelUser?.email, FINANCE.email, 'gönderen panel kullanıcısı kayıtta');
    fake.last().status = 'Transferred';
    assert.equal((await ok(panel('POST', '/api/admin/withdrawals/payoneer', { id: w.id, action: 'check' }, FINANCE), 'panel durum')).withdrawal.status, 'paid');
  });

  test('verilerimin kopyasında Payoneer bağlantım ve gönderimlerim var', async () => {
    const copy = (await ok(call('GET', '/api/me/export', null, ada.session), 'kopya')).wallet;
    assert.equal(copy.payoneerLinks.length, 1);
    assert.equal(copy.payoneerLinks[0].status, 'active');
    assert.ok(copy.payoneerPayouts.some((p) => p.status === 'paid' && p.kind === 'withdrawal'));
  });

  test('acil durdurma açıkken Payoneer ile de gönderilmez', async () => {
    const w = (await ok(ask(ada), 'talep')).withdrawal;
    await start(w.id, admin);
    await ok(call('POST', '/api/admin/finance/breaker', { open: true, reason: 'Payoneer testi' }, admin.session), 'durdur');
    const before = fake.submits.length;
    await refused(act(w.id, 'send', admin2), 409, 'payouts_paused');
    assert.equal(fake.submits.length, before);
  });
});
