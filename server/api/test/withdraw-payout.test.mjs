// Paying a withdrawal on a server with real money only (no test coins; fake-stores.mjs for a store purchase):
// staff lock a request (Ödemeye başla) before the bank transfer, so the host can no longer cancel it and take the
// diamonds back while the money is on its way; the lock re-checks who may cash out (ban, streamer rules) and the
// admin list shows staff the warning signs (ban, a first payout to this account, refunded gifts). Every request
// tells its owner in SimilarClub Sistem, so a stolen session can't cash out unseen.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { fakeStores } from './fake-stores.mjs';
import { rnd, startApi } from './harness.mjs';

const stores = await fakeStores();
const h = startApi({ ...stores.env, ALLOW_DEV_AUTH: undefined, ALLOW_TEST_TOPUP: '0', LOCK_DAYS_STORE: '0', AGENCY_JOBS: '0' });
const { call } = h;
const ok = async (p) => {
  const [st, j] = await p;
  assert.equal(st, 200, j.error);
  return j;
};
const ref = () => `p${rnd(8)}`;
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const IBAN_A = 'DE89 3704 0044 0532 0130 00';
const IBAN_B = 'GB82 WEST 1234 5698 7654 32';
const request = async (who, diamonds, account = IBAN_A) =>
  (await ok(call('POST', '/api/wallet/withdraw', { diamonds, method: 'iban', details: { holder: 'Ada Yılmaz', account }, ref: ref() }, who.session))).withdrawal;
const start = (id, who, extra = {}) => call('POST', '/api/admin/withdrawals/start', { id, ...extra }, who.session);
const decide = (body, who) => call('POST', '/api/admin/withdrawals/decide', body, who.session);
const cancel = (id, who) => call('POST', '/api/wallet/withdrawals/cancel', { id }, who.session);
const diamonds = async (who) => (await ok(call('GET', '/api/me', null, who.session))).user.diamonds;
const row = async (id, admin) => (await ok(call('GET', '/api/admin/withdrawals?status=all', null, admin.session))).rows.find((x) => x.id === id);
const host = async (name) => {
  const a = await h.account(name);
  await q("UPDATE users SET gender = 'Kadın' WHERE id = $1", [a.user.id]); // streamer-rule.mjs: who may take money out
  await h.credit(a.user.id, 500_000, { currency: 'diamond' });
  return a;
};

let admin, admin2, ada;

describe('para çekme ödemesi', () => {
  test('hazırlık', async () => {
    [admin, admin2] = await Promise.all([h.account('Finans 1', 'admin'), h.account('Finans 2', 'admin')]);
    ada = await host('Ada');
  });

  test('ödemeye alınan talep iptal edilemez; ödendi yalnız ödemeye aldıktan sonra işaretlenir', async () => {
    const w = await request(ada, 100_000);
    let r = await row(w.id, admin);
    assert.deepEqual([r.processing, r.startable, r.payable], [false, true, false], 'kilitlenmeden ödendi düğmesi yok');
    const [st0, j0] = await decide({ id: w.id, approve: true }, admin);
    assert.deepEqual([st0, j0.code], [409, 'not_started'], 'ödemeye almadan ödendi işaretlenmez');

    const s = await ok(start(w.id, admin));
    assert.equal(s.withdrawal.processing, true);
    assert.equal(s.withdrawal.status, 'pending', 'eski uygulama yine "Beklemede" görür');
    r = await row(w.id, admin);
    assert.deepEqual([r.processing, r.startable, r.payable, r.processingBy?.id], [true, false, true, admin.user.id]);
    const mine = (await ok(call('GET', '/api/wallet/withdrawals', null, ada.session))).withdrawals.find((x) => x.id === w.id);
    assert.deepEqual([mine.status, mine.processing], ['pending', true]);

    // Staff are sending the bank transfer now: the host's cancel is refused and nothing comes back.
    const before = await diamonds(ada);
    const [cs, cj] = await cancel(w.id, ada);
    assert.equal(cs, 409);
    assert.equal(cj.code, 'processing');
    assert.match(cj.error, /işleme alındı/);
    assert.equal(await diamonds(ada), before);

    // The same person pressing again is a replay; a second staffer can't take it (nobody sends it twice).
    assert.equal((await ok(start(w.id, admin))).withdrawal.processing, true);
    const [s2, j2] = await start(w.id, admin2);
    assert.deepEqual([s2, j2.code], [409, 'already_processing']);
    // Nor reject it while the first one may be sending the money (only on purpose, force).
    const [r2, k2] = await decide({ id: w.id, approve: false, note: 'yanlışlıkla' }, admin2);
    assert.deepEqual([r2, k2.code], [409, 'processing_other']);

    const d = await ok(decide({ id: w.id, approve: true, note: 'Havale yapıldı' }, admin));
    assert.equal(d.withdrawal.status, 'paid');
    assert.equal(d.withdrawal.processing, false);
    const [a] = await q("SELECT actor, detail FROM audit_events WHERE action = 'withdrawal.processing' AND target = $1", [ada.user.id]);
    assert.equal(a.actor, admin.user.id);
    assert.deepEqual([a.detail.withdrawal, a.detail.before.processing, a.detail.after.processing, a.detail.forced], [w.id, false, true, false]);
  });

  test('iptal ile ödemeye alma aynı anda: yalnız biri olur', async () => {
    for (let i = 0; i < 6; i++) {
      const w = await request(ada, 10_000);
      const [[ss], [cs]] = await Promise.all([start(w.id, admin), cancel(w.id, ada)]);
      assert.equal([ss, cs].filter((x) => x === 200).length, 1, `${ss} ${cs}`);
      const [now] = await q('SELECT status, processing_at FROM withdrawals WHERE id = $1', [w.id]);
      if (ss === 200) {
        assert.equal(now.status, 'pending');
        assert.ok(now.processing_at);
        await ok(decide({ id: w.id, approve: false, note: 'Deneme bitti' }, admin));
      } else assert.deepEqual([now.status, now.processing_at], ['cancelled', null]);
    }
  });

  test('banlı hesabın talebi: listede görünür, ödemeye alınmaz; yalnız nedeni yazılarak', async () => {
    const ece = await host('Ece');
    const w = await request(ece, 50_000, 'NL91 ABNA 0417 1643 00');
    await ok(call('POST', '/api/admin/sanctions', { user: ece.user.id, type: 'account_ban', minutes: 1440, reason: 'spam', description: 'Dolandırıcılık şüphesi' }, admin.session));
    const r = await row(w.id, admin);
    assert.ok(r.banned, 'ban görünür');
    const [st, j] = await start(w.id, admin);
    assert.deepEqual([st, j.code], [409, 'account_banned']);
    assert.equal((await start(w.id, admin, { force: true }))[0], 400, 'nedeni yazılmadan olmaz');
    assert.equal((await ok(start(w.id, admin, { force: true, note: 'Ban hakaretten; kazancı ödenir' }))).withdrawal.processing, true);
    const [a] = await q("SELECT detail FROM audit_events WHERE action = 'withdrawal.processing' AND target = $1", [ece.user.id]);
    assert.deepEqual([a.detail.forced, a.detail.banned, a.detail.note], [true, true, 'Ban hakaretten; kazancı ödenir']);
    // Rejecting stays open (the diamonds go back to the account).
    await ok(decide({ id: w.id, approve: false, note: 'Hesap banlı' }, admin));
  });

  test('talepten sonra para çekme hakkı gitti: ödemeye almada yeniden bakılır, personel nedenini görür', async () => {
    const elif = await host('Elif');
    const w = await request(elif, 50_000, 'ES91 2100 0418 4502 0005 1332');
    // Staff refuse her face check and set her gender to Erkek (verify.mjs) after the request was made.
    await q("UPDATE users SET gender = 'Erkek' WHERE id = $1", [elif.user.id]);
    const r = await row(w.id, admin);
    assert.equal(r.cashOut.allowed, false);
    assert.match(r.cashOut.why, /Erkek hesaplar/);
    const [st, j] = await start(w.id, admin);
    assert.deepEqual([st, j.code, j.why === r.cashOut.why], [409, 'not_eligible', true]);
    // A request opened before a rule changed stays payable (docs/YAYINCI_KURALLARI.md): on purpose, with a note.
    await ok(start(w.id, admin, { force: true, note: 'Kural değişmeden önce açılmış' }));
    await ok(decide({ id: w.id, approve: true, note: 'Havale yapıldı' }, admin));
  });

  test('her talep sahibine SimilarClub Sistem ile bildirilir; ilk kez ödenecek hesap personele işaretlenir', async () => {
    const notices = async () => q("SELECT title, body, ref FROM team_notices WHERE target = $1 AND category = 'withdrawal' ORDER BY id", [ada.user.id]);
    const had = (await notices()).length;
    assert.ok(had >= 1, 'önceki talepler de bildirildi');
    // IBAN A was paid to Ada before: not a new account. IBAN B never was.
    let w = await request(ada, 10_000, IBAN_A);
    let n = (await notices()).at(-1);
    assert.equal(n.ref, `withdraw:${w.id}`);
    assert.match(n.body, /10\.000 elmas/);
    assert.match(n.body, /…3000/);
    assert.doesNotMatch(n.body, /ilk kez/);
    assert.equal((await row(w.id, admin)).newPayoutAccount, false);
    await ok(cancel(w.id, ada));

    w = await request(ada, 10_000, IBAN_B);
    n = (await notices()).at(-1);
    assert.match(n.body, /ilk kez/);
    assert.match(n.body, /iptal et/);
    assert.equal((await row(w.id, admin)).newPayoutAccount, true);
    // A retry of the same request writes no second notice.
    const [again] = await q('SELECT ref FROM withdrawals WHERE id = $1', [w.id]);
    const before = (await notices()).length;
    await ok(call('POST', '/api/wallet/withdraw', { diamonds: 10_000, method: 'iban', details: { holder: 'Ada Yılmaz', account: IBAN_B }, ref: again.ref }, ada.session));
    assert.equal((await notices()).length, before);
    await ok(cancel(w.id, ada));
  });

  test('iade edilen hediyelerin elmasları personele gösterilir', async () => {
    const [buyer, zey] = await Promise.all([h.account('Alıcı'), h.account('Zeynep')]);
    await q("UPDATE users SET gender = 'Kadın' WHERE id = $1", [zey.user.id]);
    await ok(call('POST', '/api/wallet/purchase', { platform: 'android', productId: 'coins_100000', token: `paid${rnd(12)}` }, buyer.session));
    await ok(call('POST', '/api/gifts/send', { to: zey.user.id, giftId: 'c3', count: 1, ref: ref() }, buyer.session));
    const w = await request(zey, 50_000, 'TR33 0006 1005 1978 6457 8413 26');
    let r = await row(w.id, admin);
    assert.deepEqual([r.refundedDiamonds, r.unrecoveredDiamonds], [0, 0]);
    const [p] = await q('SELECT id FROM purchases WHERE user_id = $1', [buyer.user.id]);
    await ok(call('POST', '/api/admin/purchases/refund', { purchase: Number(p.id) }, admin.session));
    // The gift's diamonds were unlocked (lock 0 days here): the refund could take none of them back.
    r = await row(w.id, admin);
    assert.deepEqual([r.refundedDiamonds, r.unrecoveredDiamonds], [99_999, 99_999]);
    await ok(decide({ id: w.id, approve: false, note: 'İade edilen hediyeler' }, admin));
  });
});
