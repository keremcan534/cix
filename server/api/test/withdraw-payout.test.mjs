// Paying a withdrawal on a server with real money only (no test coins; fake-stores.mjs for a store purchase):
// staff lock a request (Ödemeye başla) before the bank transfer, so the host can no longer cancel it and take the
// diamonds back while the money is on its way; the lock re-checks who may cash out (ban, streamer rules) and the
// admin list shows staff the warning signs (ban, a first payout to this account, refunded gifts). Every request
// tells its owner in SimilarClub Sistem, so a stolen session can't cash out unseen.
// Money audit (Dec 2026): the payout rate is fixed at start (a rate saved before Ödendi doesn't change the TL), two
// people per payout (withdraw_two_person, only a super admin turns it off), one IBAN can't be taken by two accounts
// at the same moment, and Para çekme has its numbers (summary) and pages beyond 200.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { fakeStores } from './fake-stores.mjs';
import { rnd, startApi } from './harness.mjs';

const stores = await fakeStores();
const KEY = 'p'.repeat(64);
const h = startApi({ ...stores.env, PANEL_API_KEY: KEY, ALLOW_DEV_AUTH: undefined, ALLOW_TEST_TOPUP: '0', LOCK_DAYS_STORE: '0', AGENCY_JOBS: '0' });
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

/** A call from Finance Control as panel user `who` (panel.mjs). */
async function panel(method, path, body, who) {
  const r = await fetch(h.base + path, {
    method,
    headers: { 'content-type': 'application/json', 'x-panel-key': KEY, 'x-panel-user': Buffer.from(JSON.stringify(who)).toString('base64url') },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return [r.status, await r.json()];
}
const FINANCE = { id: 41, email: 'finans@panel.test', name: 'Finans Yöneticisi', role: 'finance_manager', perms: ['app.withdrawals', 'app.live_settings'] };
const SUPER = { id: 42, email: 'super@panel.test', name: 'Süper Yönetici', role: 'super_admin', perms: ['app.withdrawals', 'app.live_settings'] };
/** Saves live settings as `as` (an app session, or a panel user with `panelUser`). */
async function setLive(changes, as, { panelUser, dryRun = false } = {}) {
  const v = (await ok(call('GET', '/api/admin/live-settings', null, admin.session))).v;
  const body = { changes, reason: 'Para çekme testi', baseV: v, confirm: true, dryRun };
  return panelUser ? panel('POST', '/api/admin/live-settings', body, panelUser) : call('POST', '/api/admin/live-settings', body, as.session);
}
/** A valid IBAN of `country` around a random account number (mod 97). */
function iban(country = 'DE') {
  const bban = Array.from({ length: 18 }, () => Math.floor(Math.random() * 10)).join('');
  const digits = (bban + country + '00').replace(/[A-Z]/g, (ch) => String(ch.charCodeAt(0) - 55));
  let rest = 0;
  for (const d of digits) rest = (rest * 10 + Number(d)) % 97;
  return `${country}${String(98 - rest).padStart(2, '0')}${bban}`;
}
const tl = (usd, rate) => Math.round(usd * rate * 100) / 100;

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
    r = await row(w.id, admin2);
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

    // Two people: the starter can't mark it paid (nothing changes); the second staffer does.
    const [ss, sj] = await decide({ id: w.id, approve: true, note: 'Havale yapıldı' }, admin);
    assert.deepEqual([ss, sj.code], [409, 'same_actor']);
    assert.match(sj.error, /başka bir yetkili/);
    assert.equal((await q('SELECT status FROM withdrawals WHERE id = $1', [w.id]))[0].status, 'pending');
    const d = await ok(decide({ id: w.id, approve: true, note: 'Havale yapıldı' }, admin2));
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
    await ok(decide({ id: w.id, approve: true, note: 'Havale yapıldı' }, admin2));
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
  test('ödeme kuru ödemeye başlarken sabitlenir: sonradan kaydedilen kur ödendi tutarını değiştirmez', async () => {
    const zeynep = await host('Kur Zeynep');
    const w = await request(zeynep, 100_000, iban());
    const s = await ok(start(w.id, admin));
    assert.deepEqual([s.withdrawal.lockedUsdTry, s.withdrawal.tlNow], [49, tl(100, 49)]);
    // Someone saves a new payout rate while the bank transfer is on its way.
    await ok(setLive({ payout_usd_try: 50 }, admin));
    try {
      const list = await ok(call('GET', '/api/admin/withdrawals?status=pending', null, admin2.session));
      const r = list.rows.find((x) => x.id === w.id);
      assert.equal(list.payUsdTry, 50, 'geçerli kur');
      assert.deepEqual([r.lockedUsdTry, r.tlNow], [49, tl(100, 49)], 'gönderilecek TL sabit kurla');
      // A rate the panel never showed is refused; nothing changes.
      const [bs, bj] = await decide({ id: w.id, approve: true, note: 'Havale', payUsdTry: 47 }, admin2);
      assert.deepEqual([bs, bj.code, bj.payUsdTry, bj.tl], [409, 'rate_changed', 49, tl(100, 49)]);
      const d = await ok(decide({ id: w.id, approve: true, note: 'Havale', payUsdTry: 49 }, admin2));
      assert.deepEqual([d.withdrawal.payUsdTry, d.withdrawal.payTl], [49, tl(100, 49)], 'gönderilen TL yazılır');
      const [ev] = await q('SELECT event FROM finance_outbox WHERE key = $1', [`withdrawal-${w.id}`]);
      assert.equal(Number(ev.event.amount), tl(100, 49), 'finansa gönderilen TL gider');
      const [a] = await q("SELECT detail FROM audit_events WHERE action = 'withdrawal.processing' AND detail->>'withdrawal' = $1", [String(w.id)]);
      assert.deepEqual([a.detail.payUsdTry, a.detail.tl], [49, tl(100, 49)]);

      // An older panel sends the list's rate in effect (its row already showed the fixed TL): paid at the fixed rate.
      const w2 = await request(zeynep, 20_000, iban());
      await ok(start(w2.id, admin));
      await ok(setLive({ payout_usd_try: 51 }, admin));
      const d2 = await ok(decide({ id: w2.id, approve: true, note: 'Havale', payUsdTry: 51 }, admin2));
      assert.deepEqual([d2.withdrawal.payUsdTry, d2.withdrawal.payTl], [50, tl(20, 50)]);

      // One started before the rate was kept (migration 207): paid at the rate in effect, as before.
      const w3 = await request(zeynep, 10_000, iban());
      await ok(start(w3.id, admin));
      await q('UPDATE withdrawals SET processing_usd_try = NULL WHERE id = $1', [w3.id]);
      const d3 = await ok(decide({ id: w3.id, approve: true, note: 'Havale', payUsdTry: 51 }, admin2));
      assert.deepEqual([d3.withdrawal.payUsdTry, d3.withdrawal.payTl], [51, tl(10, 51)]);
    } finally {
      await ok(setLive({ payout_usd_try: null }, admin));
    }
  });

  test('iki kişili onay: yalnız Süper yönetici kapatır; kapalıyken tek yetkili öder', async () => {
    const [fs, fj] = await setLive({ withdraw_two_person: 0 }, null, { panelUser: FINANCE });
    assert.deepEqual([fs, fj.code], [403, 'super_only'], fj.error);
    assert.match(fj.error, /yalnız Süper yönetici kapatabilir/);
    assert.equal((await setLive({ withdraw_two_person: 0 }, null, { panelUser: FINANCE, dryRun: true }))[0], 403, 'ön izleme de olmaz');
    assert.equal((await q("SELECT count(*)::int AS n FROM live_settings WHERE key = 'withdraw_two_person'"))[0].n, 0, 'kaydedilmedi');
    // Without confirm: turning it off asks twice.
    const v = (await ok(call('GET', '/api/admin/live-settings', null, admin.session))).v;
    const [cs, cj] = await panel('POST', '/api/admin/live-settings', { changes: { withdraw_two_person: 0 }, reason: 'Tek kişi', baseV: v }, SUPER);
    assert.deepEqual([cs, cj.code], [409, 'confirm_needed']);
    await ok(setLive({ withdraw_two_person: 0 }, null, { panelUser: SUPER }));
    try {
      const fatma = await host('Tek Kişi Fatma');
      const w = await request(fatma, 10_000, iban());
      await ok(start(w.id, admin));
      const r = await row(w.id, admin);
      assert.deepEqual([r.payable, r.otherStaff], [true, false]);
      assert.equal((await ok(call('GET', '/api/admin/withdrawals', null, admin.session))).twoPerson, false);
      assert.equal((await ok(decide({ id: w.id, approve: true, note: 'Havale' }, admin))).withdrawal.status, 'paid');
    } finally {
      // Turning it back on needs nobody special.
      await ok(setLive({ withdraw_two_person: null }, null, { panelUser: FINANCE }));
    }
    assert.equal((await ok(call('GET', '/api/admin/withdrawals', null, admin.session))).twoPerson, true);
    const [log] = await q("SELECT detail FROM audit_events WHERE action = 'live_settings.set' AND detail::text LIKE '%withdraw_two_person%' ORDER BY id LIMIT 1");
    assert.equal(log.detail.changes[0].after, 0);
  });

  test('aynı IBAN iki hesaptan aynı anda: yalnız biri alır', async () => {
    for (let i = 0; i < 5; i++) {
      const [x, y] = await Promise.all([host(`Yarış A${i}`), host(`Yarış B${i}`)]);
      const account = iban('NL');
      const res = await Promise.all([x, y].map((p) => call('POST', '/api/wallet/withdraw', { diamonds: 10_000, method: 'iban', details: { holder: 'Ada Yılmaz', account }, ref: ref() }, p.session)));
      assert.deepEqual(res.map(([st]) => st).sort(), [200, 409], JSON.stringify(res.map(([, j]) => j.error)));
      assert.equal(res.find(([st]) => st === 409)[1].code, 'iban_taken');
      assert.equal((await q("SELECT count(DISTINCT user_id)::int AS n FROM withdrawals WHERE account = $1 AND status = 'pending'", [account]))[0].n, 1);
    }
  });

  test('para çekme özeti: duruma göre adet, elmas, USD, TL; gerçek ve test parası ayrı; dönem Türkiye günüyle', async () => {
    const sum = async (qs = '', who = admin) => ok(call('GET', `/api/admin/withdrawals/summary${qs}`, null, who.session));
    assert.equal((await call('GET', '/api/admin/withdrawals/summary', null, ada.session))[0], 403, 'yönetici değil');
    for (const qs of ['?from=2026-13-01', '?to=dün', '?from=2026-02-30', '?from=2026-05-02&to=2026-05-01', '?from=2024-01-01&to=2025-12-31'])
      assert.equal((await call('GET', `/api/admin/withdrawals/summary${qs}`, null, admin.session))[0], 400, qs);
    const s0 = await sum();
    assert.equal(s0.to, new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10), 'bugün (Türkiye)');
    assert.equal(s0.from, `${s0.to.slice(0, 8)}01`, 'ayın başı');
    assert.equal(s0.playMoney, false);
    // The same numbers as the table itself.
    const [db0] = await q("SELECT count(*)::int AS n, coalesce(sum(pay_tl), 0)::float AS tl FROM withdrawals WHERE status = 'paid' AND NOT play AND decided_at >= date_trunc('month', now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul'");
    assert.deepEqual([s0.real.paid.count, s0.real.paid.tl], [db0.n, db0.tl]);
    const [open] = await q("SELECT count(*)::int AS n FROM withdrawals WHERE status = 'pending' AND processing_at IS NULL AND NOT play");
    assert.equal(s0.real.pending.count, open.n);
    // Bekleyen yayıncı hakedişleri (Ana panel): the diamonds of those who may cash out now, at the payout rate; a man's
    // diamonds (no right to cash out) are not in it.
    assert.ok(s0.balance.people >= 0 && s0.balance.diamonds >= 0);
    assert.equal(s0.balance.usd, Math.round(s0.balance.diamonds / 10) / 100);
    const man = await h.account('Özet Erkek');
    await q("UPDATE users SET gender = 'Erkek' WHERE id = $1", [man.user.id]);
    await h.credit(man.user.id, 70_000, { currency: 'diamond' });
    assert.deepEqual((await sum()).balance, s0.balance, 'erkeğin elması sayılmaz');

    const gul = await host('Özet Gül');
    const w1 = await request(gul, 30_000, iban());
    let s = await sum();
    assert.deepEqual([s.real.pending.count - s0.real.pending.count, s.real.pending.diamonds - s0.real.pending.diamonds, s.real.pending.usd - s0.real.pending.usd], [1, 30_000, 30]);
    assert.equal(Math.round((s.real.pending.tl - s0.real.pending.tl) * 100), Math.round(tl(30, 49) * 100));
    await ok(start(w1.id, admin));
    s = await sum();
    assert.deepEqual([s.real.pending.count - s0.real.pending.count, s.real.processing.count - s0.real.processing.count], [0, 1]);
    await ok(decide({ id: w1.id, approve: true, note: 'Havale' }, admin2));
    s = await sum();
    assert.deepEqual([s.real.processing.count - s0.real.processing.count, s.real.paid.count - s0.real.paid.count, s.real.paid.diamonds - s0.real.paid.diamonds], [0, 1, 30_000]);
    assert.equal(Math.round((s.real.paid.tl - s0.real.paid.tl) * 100), Math.round(tl(30, 49) * 100));
    const w2 = await request(gul, 10_000, iban());
    await ok(decide({ id: w2.id, approve: false, note: 'Eksik' }, admin));
    const w3 = await request(gul, 20_000, iban());
    await ok(cancel(w3.id, gul));
    s = await sum();
    assert.deepEqual([s.real.rejected.count - s0.real.rejected.count, s.real.cancelled.count - s0.real.cancelled.count, s.real.requested.count - s0.real.requested.count], [1, 1, 3]);
    assert.equal(s.real.cancelled.diamonds - s0.real.cancelled.diamonds, 20_000);
    // A play-money request is counted apart.
    await q('UPDATE withdrawals SET play = true WHERE id = $1', [w3.id]);
    const sp = await sum();
    assert.deepEqual([sp.real.cancelled.count, sp.play.cancelled.count - s0.play.cancelled.count], [s.real.cancelled.count - 1, 1]);
    // Another period: nothing decided then; the open ones are a picture of now, whatever the period.
    const old = await sum('?from=2020-01-01&to=2020-01-31');
    assert.deepEqual([old.from, old.to, old.real.paid.count, old.real.requested.count, old.real.pending.count], ['2020-01-01', '2020-01-31', 0, 0, sp.real.pending.count]);
    // Finance Control reads it too (PANEL_ROUTES).
    const [ps, pj] = await panel('GET', '/api/admin/withdrawals/summary', undefined, FINANCE);
    assert.deepEqual([ps, pj.real.paid.count], [200, sp.real.paid.count]);
  });

  test('liste sayfalanır: toplam sayı ve sonraki sayfa', async () => {
    for (const qs of ['?cursor=abc', '?cursor=0', '?limit=0', '?limit=201', '?limit=1.5'])
      assert.equal((await call('GET', `/api/admin/withdrawals${qs}`, null, admin.session))[0], 400, qs);
    for (const [status, order] of [['all', 'DESC'], ['pending', 'ASC'], ['paid', 'DESC']]) {
      const want = (await q(`SELECT id FROM withdrawals WHERE ($1 = 'all' OR status = $1) ORDER BY id ${order}`, [status])).map((x) => Number(x.id));
      assert.ok(status !== 'all' || want.length > 4, 'birkaç sayfa olsun');
      const got = [];
      let cursor = null;
      for (let i = 0; i < 100; i++) {
        const page = await ok(call('GET', `/api/admin/withdrawals?status=${status}&limit=3${cursor ? `&cursor=${cursor}` : ''}`, null, admin.session));
        assert.equal(page.total, want.length);
        assert.ok(page.rows.length <= 3);
        got.push(...page.rows.map((x) => x.id));
        cursor = page.nextCursor;
        if (cursor === null) break;
      }
      assert.deepEqual(got, want, status);
    }
    // Without paging (an older panel): the first 200 as before, with the total.
    const all = await ok(call('GET', '/api/admin/withdrawals?status=all', null, admin.session));
    assert.equal(all.nextCursor, null);
    assert.equal(all.rows.length, all.total);
  });
});
