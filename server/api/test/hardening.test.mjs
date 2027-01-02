// A server set up like production, against a real Postgres (harness.mjs) and a local stand-in for the stores
// and LiveKit (fake-stores.mjs): no development sign-in, no test coins, store test purchases refused, paid
// withdrawals, Google Play refunds read on a timer, the sign-in code limits and voice rooms that end and kick.
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { fakeStores } from './fake-stores.mjs';
import { rnd, startApi } from './harness.mjs';

const stores = await fakeStores();
const REVIEW_PHONE = '+905550000009';
const REVIEW_CODE = '135791';
const h = startApi({
  ...stores.env,
  ALLOW_DEV_AUTH: undefined,
  ALLOW_TEST_TOPUP: '0',
  LOCK_DAYS_STORE: '0',
  AGENCY_JOBS: '0',
  SMS_PROVIDER: 'log',
  PHONE_SIGN_IN: '1',
  OTP_GLOBAL_PER_HOUR: '3',
  OTP_REVIEW_PHONE: REVIEW_PHONE,
  OTP_REVIEW_CODE: REVIEW_CODE,
  OTP_REVIEW_MAX_TRIES: '3',
  GOOGLE_VOIDED_POLL_MIN: '0.01',
});
const { call } = h;
const ok = async (p) => {
  const [st, j] = await p;
  assert.equal(st, 200, j.error);
  return j;
};
const ref = () => `h${rnd(8)}`;
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const until = async (fn, ms = 5000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return false;
};
const buyGoogle = (s, productId, token) => call('POST', '/api/wallet/purchase', { platform: 'android', productId, token }, s);
const buyApple = (s, productId, transactionId) => call('POST', '/api/wallet/purchase', { platform: 'ios', productId, transactionId }, s);
const me = async (s) => (await ok(call('GET', '/api/me', null, s))).user;

let admin, buyer, host, bank;

describe('yayın sunucusu', () => {
  // Elmas bozdurma alt sınırı (Canlı ayarlar › sell_min_usd, 10 USD) off for the whole file: the sales here are of
  // 1.000 diamonds or so and test other rules (the limit itself: sell-min.test.mjs).
  before(() => h.setLive({ sell_min_usd: 0 }));
  test('geliştirme girişi kapalı; test jetonu, test satın alması ve serbest test hediyesi yok', async () => {
    [admin, buyer, host] = await Promise.all([h.account('Yönetici', 'admin'), h.account('Alıcı'), h.account('Yayıncı')]);
    const [devSt, dev] = await call('POST', '/api/auth/dev', { deviceKey: rnd(24), name: 'Deneme' });
    assert.deepEqual([devSt, dev.code], [403, 'dev_auth_off'], 'cihaz oturumu biten telefon hesabıyla yeniden girişe yönlenir');
    assert.equal((await call('POST', '/api/wallet/test-topup', { amount: 1000, ref: ref() }, buyer.session))[0], 403);
    assert.equal((await call('POST', '/api/wallet/purchase', { platform: 'test', productId: 'coins_1000', transactionId: ref() }, buyer.session))[0], 403);
    assert.equal((await call('POST', '/api/wallet/gift', { to: host.user.id, amount: 10, ref: ref() }, buyer.session))[0], 403);
    assert.equal((await me(buyer.session)).coins, 0);
  });

  test('Google Play: ödenmiş satın alma yüklenir; lisans testçisi ve promosyon kodu reddedilir, tüketilmez', async () => {
    for (const token of [`test-${rnd(12)}`, `promo-${rnd(12)}`]) {
      const [st, j] = await buyGoogle(buyer.session, 'coins_1000', token);
      assert.equal(st, 402, token);
      assert.match(j.error, /Test satın alması/);
      assert.ok(!stores.consumed.includes(token), 'tüketilmedi, Google kendisi iade eder');
    }
    assert.equal((await q('SELECT count(*)::int AS n FROM purchases'))[0].n, 0);

    const token = `paid${rnd(12)}`;
    const j = await ok(buyGoogle(buyer.session, 'coins_100000', token));
    assert.equal(j.coins, 100_000);
    assert.equal(j.user.coins, 100_000);
    // Consumed after the answer (purchases.mjs): it doesn't wait for Google.
    assert.ok(await until(() => stores.consumed.includes(token)), 'tüketildi');
    const [lot] = await q("SELECT channel FROM coin_lots WHERE user_id = $1 AND amount = 100000", [buyer.user.id]);
    assert.equal(lot.channel, 'google');
    const [p] = await q('SELECT sandbox FROM purchases WHERE user_id = $1', [buyer.user.id]);
    assert.equal(p.sandbox, false);
    assert.equal(Number((await q('SELECT svip_xp FROM users WHERE id = $1', [buyer.user.id]))[0].svip_xp), 100_000);
  });

  test('App Store: sandbox (ve üretim sunucusundan gelen sandbox kaydı) reddedilir; üretim yüklenir', async () => {
    stores.apple.sandbox.set('200000001', { productId: 'coins_1000' });
    stores.apple.prod.set('100000002', { productId: 'coins_1000', environment: 'Sandbox' });
    stores.apple.prod.set('100000001', { productId: 'coins_1000' });
    for (const id of ['200000001', '100000002']) assert.equal((await buyApple(buyer.session, 'coins_1000', id))[0], 402, id);
    const j = await ok(buyApple(buyer.session, 'coins_1000', '100000001'));
    assert.equal(j.coins + j.bonus, 2_000);
    assert.equal(j.user.coins, 102_000);
    assert.equal((await q("SELECT count(*)::int AS n FROM coin_lots WHERE channel = 'test'"))[0].n, 0);
    // Before the first App Store release Apple's production address answers 401: a test purchase is still refused as one.
    stores.apple.status.prod = 401;
    const [st, no] = await buyApple(buyer.session, 'coins_1000', '200000001').finally(() => (stores.apple.status = {}));
    assert.equal(st, 402, no.error);
    assert.equal((await me(buyer.session)).coins, 102_000, 'jeton yüklenmez');
  });

  test('para çekme: gerçek parayla sunucuda yönetici öder', async () => {
    await ok(call('POST', '/api/gifts/send', { to: host.user.id, giftId: 'c3', count: 1, ref: ref() }, buyer.session));
    await h.sql.query("UPDATE users SET gender = 'Kadın' WHERE id = $1", [host.user.id]); // streamer-rule.mjs: who may take money out
    const w = (await ok(call('POST', '/api/wallet/withdraw', { diamonds: 50_000, method: 'iban', details: { holder: 'Ada Yılmaz', account: 'DE89 3704 0044 0532 0130 00' }, ref: ref() }, host.session))).withdrawal;
    assert.equal(w.usd, 50, '50.000 elmas = 50 USD (1.000 elmas = 1 USD)');
    const list = await ok(call('GET', '/api/admin/withdrawals', null, admin.session));
    assert.equal(list.playMoney, false);
    let row = list.rows.find((x) => x.id === w.id);
    assert.deepEqual([row.startable, row.payable], [true, false]);
    // Ödemeye başla (audit Dec 2026): locked before the bank transfer, so the host can't cancel it meanwhile.
    assert.equal((await ok(call('POST', '/api/admin/withdrawals/start', { id: w.id }, admin.session))).withdrawal.processing, true);
    // Two people (Dec 2026): the starter sees it not payable (otherStaff) and is refused; another admin marks it paid.
    const mine = (await ok(call('GET', '/api/admin/withdrawals', null, admin.session))).rows.find((x) => x.id === w.id);
    assert.deepEqual([mine.payable, mine.otherStaff], [false, true]);
    const [same, sj] = await call('POST', '/api/admin/withdrawals/decide', { id: w.id, approve: true, note: 'Havale yapıldı', payUsdTry: 49 }, admin.session);
    assert.deepEqual([same, sj.code], [409, 'same_actor']);
    const admin2 = await h.account('İkinci yönetici', 'admin');
    row = (await ok(call('GET', '/api/admin/withdrawals', null, admin2.session))).rows.find((x) => x.id === w.id);
    assert.deepEqual([row.startable, row.payable, row.otherStaff, row.lockedUsdTry], [false, true, false, 49]);
    // Ödeme kuru (24 Nov 2026): the panel shows the TL to send at 1 USD = 49 TL; a decision made on another rate is
    // refused with the new amount and nothing changes.
    assert.deepEqual([list.payUsdTry, row.tlNow, row.payUsdTry, row.payTl], [49, 2450, null, null]);
    const [st, j] = await call('POST', '/api/admin/withdrawals/decide', { id: w.id, approve: true, note: 'Havale yapıldı', payUsdTry: 48 }, admin2.session);
    assert.deepEqual([st, j.code, j.payUsdTry, j.tl], [409, 'rate_changed', 49, 2450]);
    const d = await ok(call('POST', '/api/admin/withdrawals/decide', { id: w.id, approve: true, note: 'Havale yapıldı', payUsdTry: 49 }, admin2.session));
    assert.equal(d.withdrawal.status, 'paid');
    assert.deepEqual([d.withdrawal.payUsdTry, d.withdrawal.payTl], [49, 2450], 'ödenen kur ve TL talebe yazılır');
    assert.equal(d.withdrawal.statusLabel, 'Ödendi');
    assert.equal((await me(host.session)).diamonds, 49_999);
    assert.equal((await call('POST', '/api/wallet/withdrawals/cancel', { id: w.id }, host.session))[0], 409, 'ödenmiş talep iptal edilmez');
    const [a] = await q("SELECT actor, detail FROM audit_events WHERE action = 'withdrawal.paid'");
    assert.equal(a.actor, admin2.user.id);
    assert.equal(a.detail.withdrawal, w.id);
    assert.deepEqual([a.detail.payUsdTry, a.detail.payTl], [49, 2450]);
    assert.equal((await ok(call('GET', '/api/wallet/withdrawals', null, host.session))).withdrawals[0].status, 'paid');
  });

  test('Google Play iadesi kendiliğinden işlenir: jeton, kilitli elmas ve ajans komisyonu geri alınır; tekrar okumak bir şey değiştirmez', async () => {
    const [owner, streamer, buyer2] = await Promise.all([h.account('Ajans Sahibi'), h.account('Ajans Yayıncısı'), h.account('Alıcı 2')]);
    const agency = (await ok(call('POST', '/api/admin/agency/create', { name: 'Deneme Ajans', owner: owner.user.id }, admin.session))).agency;
    await q("UPDATE users SET gender = 'Kadın' WHERE id = $1", [streamer.user.id]);
    await ok(call('POST', '/api/admin/agency/assign', { streamer: streamer.user.id, agencyId: agency.id, reason: 'Sözleşme imzalandı' }, admin.session));

    const token = `void${rnd(12)}`;
    await ok(buyGoogle(buyer2.session, 'coins_100000', token));
    await ok(call('POST', '/api/gifts/send', { to: streamer.user.id, giftId: 'c3', count: 1, ref: ref() }, buyer2.session));
    // The store lock is 0 days on this server; this gift's diamonds are put back under lock, as in production.
    await q("UPDATE diamond_locks SET unlock_at = now() + interval '7 days' WHERE user_id = $1", [streamer.user.id]);
    const gift = await q("SELECT c.base_diamonds FROM agency_commissions c JOIN income_events e ON e.id = c.income_event_id WHERE c.streamer_id = $1 AND e.source_type = 'gift'", [streamer.user.id]);
    assert.equal(Number(gift[0].base_diamonds), 99_999, 'hediye komisyonu yazıldı');

    const [p] = await q('SELECT id, transaction_id FROM purchases WHERE user_id = $1', [buyer2.user.id]);
    stores.voided.push({ orderId: p.transaction_id, purchaseToken: token, voidedTimeMillis: String(Date.now()), voidedReason: 1 });
    stores.voided.push({ orderId: 'GPA.0000-unknown', purchaseToken: 'unknown-token', voidedTimeMillis: String(Date.now()) });
    assert.ok(await until(async () => (await q('SELECT status FROM purchases WHERE id = $1', [p.id]))[0].status === 'refunded'), 'zamanlayıcı iadeyi işledi');

    assert.equal((await me(streamer.session)).diamonds, 0);
    assert.equal((await me(buyer2.session)).coins, 0);
    const [ev] = await q("SELECT diamonds, calc_status FROM income_events WHERE streamer_id = $1 AND source_type = 'refund'", [streamer.user.id]);
    assert.equal(Number(ev.diamonds), -99_999);
    assert.equal(ev.calc_status, 'done');
    const back = await q("SELECT c.base_diamonds, c.agency_id FROM agency_commissions c JOIN income_events e ON e.id = c.income_event_id WHERE c.streamer_id = $1 AND e.source_type = 'refund'", [streamer.user.id]);
    assert.equal(Number(back[0].base_diamonds), -99_999, 'komisyon geri alındı');
    assert.equal(back[0].agency_id, agency.id);
    const [a] = await q("SELECT actor, detail FROM audit_events WHERE action = 'purchase.refund'");
    assert.equal(a.actor, null);
    assert.equal(a.detail.source, 'google_voided');
    assert.equal(a.detail.commissionDiamonds, 99_999);

    // The same list read again (the timer and this button): nothing more is taken.
    let again;
    assert.ok(
      await until(async () => {
        const [st, j] = await call('POST', '/api/admin/purchases/voided-sync', null, admin.session);
        if (st === 409) return false;
        assert.equal(st, 200, j.error);
        again = j;
        return true;
      }),
    );
    assert.deepEqual(again, { checked: 2, refunded: 0, unknown: 1, failed: 0, subscriptionsEnded: 0 });
    assert.equal((await q("SELECT count(*)::int AS n FROM income_events WHERE source_type = 'refund'"))[0].n, 1);
    assert.equal((await call('POST', '/api/admin/purchases/refund', { purchase: Number(p.id) }, admin.session))[0], 409, 'elle ikinci iade');
    assert.equal((await call('POST', '/api/admin/purchases/voided-sync', null, buyer.session))[0], 403);
    assert.ok(stores.voidedCalls >= 2);
  });

  test('SMS kodu: saatte bütün numaralara en çok OTP_GLOBAL_PER_HOUR kod', async () => {
    const phone = (i) => `+90532${String(7000000 + i)}`;
    for (let i = 0; i < 3; i++) assert.equal((await call('POST', '/api/auth/otp/start', { phone: phone(i) }))[0], 200, `kod ${i + 1}`);
    const [st, j] = await call('POST', '/api/auth/otp/start', { phone: phone(3) });
    assert.equal(st, 429);
    assert.match(j.error, /çok fazla kod/);
    assert.equal((await q('SELECT count(*)::int AS n FROM otp_sends'))[0].n, 3);
  });

  test('inceleme numarası: OTP_REVIEW_MAX_TRIES yanlış koddan sonra bir saat kilitli', async () => {
    const verify = (code) => call('POST', '/api/auth/otp/verify', { phone: REVIEW_PHONE, code, name: 'İnceleme' });
    assert.equal((await ok(verify(REVIEW_CODE))).user.name, 'İnceleme', 'doğru kod girer');
    for (let i = 0; i < 3; i++) assert.equal((await verify('000000'))[0], 400, `yanlış ${i + 1}`);
    const [st, j] = await verify(REVIEW_CODE);
    assert.equal(st, 429, 'kilitliyken doğru kod da girmez');
    assert.match(j.error, /bir saat sonra/);
    await q("UPDATE otp_review_lock SET locked_until = now() - interval '1 second'");
    await ok(verify(REVIEW_CODE));
    const [lock] = await q("SELECT fails FROM otp_review_lock WHERE channel = 'sms' AND target = $1", [REVIEW_PHONE]);
    assert.equal(lock.fails, 0);
  });

  test('ses odası: çıkarılan kişi LiveKit\'ten de çıkar; kapanan oda LiveKit\'te biter; örnek oda yok', async () => {
    const [owner, guest] = await Promise.all([h.account('Oda Sahibi'), h.account('Misafir')]);
    const room = (await ok(call('POST', '/api/rooms', { title: 'Sohbet' }, owner.session))).room;
    const name = `oda-${room.id}`;
    await ok(call('GET', `/token?room=${name}`, null, guest.session));
    await ok(call('POST', '/api/rooms/ban', { room: room.id, user: guest.user.id, minutes: 10 }, owner.session));
    const kick = stores.livekit.find((x) => x.method === 'RemoveParticipant');
    assert.deepEqual(kick.body, { room: name, identity: guest.user.id });
    assert.deepEqual(kick.grant, { roomAdmin: true, room: name });
    assert.equal(kick.signed, true);
    assert.equal((await call('GET', `/token?room=${name}`, null, guest.session))[0], 403);

    await ok(call('POST', '/api/rooms/close', { id: room.id }, owner.session));
    const del = stores.livekit.find((x) => x.method === 'DeleteRoom');
    assert.deepEqual(del.body, { room: name });
    assert.deepEqual(del.grant, { roomCreate: true });
    assert.equal((await call('GET', `/token?room=${name}`, null, owner.session))[0], 410);
    assert.equal((await call('GET', '/token?room=oda-r1', null, owner.session))[0], 404);
  });

  test('anında bozdur, gerçek parayla sunucuda: banka elmas olarak alır, Çevir ile jetona çevirir, çekemez; ev sahibine TL borçlanır', async () => {
    bank = await h.account('Jeton Noktası');
    await ok(call('POST', '/api/admin/jeton/bank', { user: bank.user.id, enabled: true }, admin.session));
    // `host`, a woman's account, kept 49.999 diamonds of the paid withdrawal's gift: locked again first, as in production.
    const sell = (to, diamonds, r = ref()) => call('POST', '/api/jeton/sell-diamonds', { bank: to.user.id, diamonds, ref: r }, host.session);
    await q("UPDATE diamond_locks SET unlock_at = now() + interval '7 days' WHERE user_id = $1", [host.user.id]);
    const [ls, lj] = await sell(bank, 1000);
    assert.equal(ls, 409);
    assert.match(lj.error, /kilidi/);
    await q('UPDATE diamond_locks SET unlock_at = now() WHERE user_id = $1', [host.user.id]);
    assert.equal((await sell(buyer, 1000))[0], 404, 'banka değil');
    assert.equal((await sell(bank, 99))[0], 400);
    const had = (await me(host.session)).diamonds;
    const once = ref();
    const out = await ok(sell(bank, 1000, once));
    assert.equal(out.user.diamonds, had - 1000);
    // The bank hears of it, once, with who sold and what it owes (owners, 23 Dec 2026: no notice came to the bank).
    assert.equal((await ok(sell(bank, 1000, once))).replay, true);
    const heard = () => q("SELECT title, body, link, category, ref FROM team_notices WHERE target = $1 AND ref LIKE 'bozdurma:%'", [bank.user.id]);
    for (let i = 0; i < 100 && !(await heard()).length; i++) await new Promise((r) => setTimeout(r, 20));
    const no = (await q('SELECT public_no FROM users WHERE id = $1', [host.user.id]))[0].public_no;
    assert.deepEqual(await heard(), [
      {
        title: '💎 Yeni bozdurma geldi',
        body: `Yayıncı (ID ${no}) sana 1.000 elmas bozdurdu. Ödeyeceğin tutar 49,00 TL. Ödemeyi yapınca Coins Bank › Gelen bozdurmalar bölümünde Kabul et.`,
        link: '/coins-bank',
        category: 'coins_bank',
        ref: `bozdurma:${out.transfer.id}`,
      },
    ]);
    const b = await me(bank.session);
    assert.deepEqual([b.coins, b.diamonds], [0, 1000], 'bankaya elmas olarak geçer');
    const t = out.transfer;
    assert.deepEqual([t.kind, t.from.id, t.to.id, t.diamonds, t.coins, t.valueTl], ['diamond_sale', host.user.id, bank.user.id, 1000, 0, 49]);
    // No gift: no Yankı points (no counterparty on the bank's row).
    assert.deepEqual(await q("SELECT counterparty, channel, reason FROM ledger WHERE user_id = $1 AND currency = 'diamond'", [bank.user.id]), [
      { counterparty: null, channel: 'bozdurma', reason: `Elmas bozdurma: Yayıncı (ID ${(await q('SELECT public_no FROM users WHERE id = $1', [host.user.id]))[0].public_no})` },
    ]);
    // The bank can't take them out or sell them on to another bank; it turns them into coins with Çevir.
    const other = await h.account('İkinci Banka');
    await ok(call('POST', '/api/admin/jeton/bank', { user: other.user.id, enabled: true }, admin.session));
    const [st, j] = await call('POST', '/api/jeton/sell-diamonds', { bank: other.user.id, diamonds: 1000, ref: ref() }, bank.session);
    assert.deepEqual([st, j.code], [403, 'coins_bank']);
    const [ws, wj] = await call('POST', '/api/wallet/withdraw', { diamonds: 50_000, method: 'other', details: { holder: 'Banka Sahibi', account: 'hesap 12345' }, ref: ref() }, bank.session);
    assert.deepEqual([ws, wj.code], [403, 'coins_bank']);
    const x = await ok(call('POST', '/api/wallet/exchange', { usdTry: 50.62, coinValueTl: 220, diamonds: 1000, ref: ref() }, bank.session));
    assert.equal(x.coins, 230);
  });

  test('kilidi açıldıktan sonra gelen Google iadesi: geri alınamayan elmas alarm verir, ödeyeni ve kazananı gösterir', async () => {
    const alerts = async () => (await ok(call('GET', '/api/admin/alerts', null, admin.session))).warnings;
    assert.ok(!(await alerts()).some((w) => w.code === 'refund_unrecovered'), 'elmasları kilitliyken gelen iade (yukarıda) kayıp değil');
    const [payer, earner] = await Promise.all([h.account('Kart Sahibi'), h.account('Kazanan')]);
    const token = `late${rnd(12)}`;
    await ok(buyGoogle(payer.session, 'coins_1000', token));
    // The store lock is 0 days on this server: the gift's lock is already open, as on day 8 in production.
    await ok(call('POST', '/api/gifts/send', { to: earner.user.id, giftId: 'g4', count: 1, ref: ref() }, payer.session));
    const [p] = await q('SELECT id, transaction_id FROM purchases WHERE user_id = $1', [payer.user.id]);
    stores.voided.push({ orderId: p.transaction_id, purchaseToken: token, voidedTimeMillis: String(Date.now()), voidedReason: 1 });
    assert.ok(await until(async () => (await q('SELECT status FROM purchases WHERE id = $1', [p.id]))[0].status === 'refunded'), 'zamanlayıcı iadeyi işledi');
    assert.equal((await me(earner.session)).diamonds, 200, 'kilidi açık elmas kazananda kaldı');
    const w = (await alerts()).find((x) => x.code === 'refund_unrecovered');
    assert.ok(w, 'alarm');
    assert.equal(w.value, 200);
    assert.deepEqual(w.details, [{ payer: payer.user.id, purchase: Number(p.id), diamonds: 200, earners: [{ user: earner.user.id, diamonds: 200 }], source: 'google_voided', at: w.details[0].at }]);
    // İade edenler: staff see every refund with the buyer to call, who kept the diamonds, and mark it followed up.
    assert.ok((await alerts()).some((x) => x.code === 'refund_contact_open'), 'aranmamış iade alarmı');
    const list = await ok(call('GET', '/api/admin/purchases/refunds', null, admin.session));
    const row = list.refunds.find((x) => x.id === Number(p.id));
    const no = async (u) => String((await q('SELECT public_no FROM users WHERE id = $1', [u.user.id]))[0].public_no);
    assert.deepEqual(
      [row.kind, row.unrecoveredDiamonds, row.user.publicNo, row.user.name, row.keptBy, row.contacted],
      ['refund', 200, await no(payer), 'Kart Sahibi', [{ name: 'Kazanan', publicNo: await no(earner), diamonds: 200 }], null],
    );
    assert.equal(list.open, list.refunds.length);
    assert.equal((await call('POST', '/api/admin/purchases/refund-contact', { purchase: Number(p.id), note: '' }, admin.session))[0], 400);
    assert.equal((await call('POST', '/api/admin/purchases/refund-contact', { purchase: Number(p.id), note: 'x' }, payer.session))[0], 403);
    for (const x of list.refunds) await ok(call('POST', '/api/admin/purchases/refund-contact', { purchase: x.id, note: 'Arandı, iade nedeni soruldu' }, admin.session));
    const after = await ok(call('GET', '/api/admin/purchases/refunds', null, admin.session));
    assert.equal(after.open, 0);
    assert.equal(after.refunds.find((x) => x.id === Number(p.id)).contacted.note, 'Arandı, iade nedeni soruldu');
    assert.ok(!(await alerts()).some((x) => x.code === 'refund_contact_open'), 'hepsi arandı: alarm biter');
  });

  test('Google iade kontrolü hata verirse ya da durursa alarm verir; düzelince alarm biter', async () => {
    const codes = async () => (await ok(call('GET', '/api/admin/alerts', null, admin.session))).warnings.map((w) => w.code);
    const quiet = async () => {
      const c = await codes();
      return !c.includes('refund_sync_failed') && !c.includes('refund_sync_stale');
    };
    assert.ok(await until(quiet), 'çalışırken alarm yok');
    // Google refuses a startTime older than 30 days (400): the first round asks a little less.
    assert.ok(stores.voidedStart > Date.now() - 30 * 86_400_000 + 60_000, 'startTime 30 günden yeni');
    stores.voidedStatus = 403;
    try {
      assert.ok(await until(async () => (await codes()).includes('refund_sync_failed')), 'hata');
      const w = (await ok(call('GET', '/api/admin/alerts', null, admin.session))).warnings.find((x) => x.code === 'refund_sync_failed');
      assert.match(w.message, /google voided 403/);
      // Rounds every second here: three missed ones and the first round's wait (4 s) make it stale.
      assert.ok(await until(async () => (await codes()).includes('refund_sync_stale'), 10_000), 'durdu');
    } finally {
      stores.voidedStatus = 0;
    }
    assert.ok(await until(quiet), 'düzelince alarm biter');
  });

  test("mağaza doğrulaması: bir hesap dakikada en çok 10 kez sorar (jeton paketi ve abonelik birlikte); fazlası 429 ve Google'a gitmez", async () => {
    const spam = await h.account('Kota');
    const reads = stores.productReads;
    const answers = [];
    for (let i = 0; i < 25; i++) answers.push((await buyGoogle(spam.session, 'coins_1000', `test-${rnd(12)}`))[0]);
    const asked = answers.filter((st) => st !== 429);
    // A minute's window may turn over during the loop: at most two windows' worth go through.
    assert.ok(asked.length >= 10 && asked.length <= 20 && asked.every((st) => st === 402), String(answers));
    assert.equal(stores.productReads - reads, asked.length, 'a refused look-up never reaches Google');
    assert.equal(answers.at(-1), 429);
    const [st, j] = await call('POST', '/api/vip/subscribe', { platform: 'android', productId: 'vip_7d', token: `sub${rnd(30)}` }, spam.session);
    assert.equal(st, 429, 'abonelik de aynı sayaçta');
    assert.match(j.error, /bir dakika bekleyip/);
    // Someone else is not held up by it.
    assert.equal((await buyGoogle(buyer.session, 'coins_1000', `test-${rnd(12)}`))[0], 402);
  });

  test('veritabanında bir kez test jetonu olduysa hiçbir çekim ödenmez (yalnızca reddedilir)', async () => {
    await ok(buyGoogle(buyer.session, 'coins_100000', `paid${rnd(12)}`));
    await ok(call('POST', '/api/gifts/send', { to: host.user.id, giftId: 'c3', count: 1, ref: ref() }, buyer.session));
    await h.credit((await h.account('Eski test')).user.id, 10);
    await h.sql.query("UPDATE users SET gender = 'Kadın' WHERE id = $1", [host.user.id]); // streamer-rule.mjs: who may take money out
    const w = (await ok(call('POST', '/api/wallet/withdraw', { diamonds: 50_000, method: 'other', details: { holder: 'Ada Yılmaz', account: 'Wise: ada@example.com' }, ref: ref() }, host.session))).withdrawal;
    const row = (await ok(call('GET', '/api/admin/withdrawals', null, admin.session))).rows.find((x) => x.id === w.id);
    assert.equal(row.payable, false);
    const [st, j] = await call('POST', '/api/admin/withdrawals/decide', { id: w.id, approve: true }, admin.session);
    assert.equal(st, 409);
    assert.match(j.error, /test jetonu/);
    // Nor is a diamond sold to a Jeton Noktası for TL (the test database on a server with TEST_MODE=0).
    const had = (await me(host.session)).diamonds;
    const [ss, sj] = await call('POST', '/api/jeton/sell-diamonds', { bank: bank.user.id, diamonds: 1000, ref: ref() }, host.session);
    assert.equal(ss, 409);
    assert.match(sj.error, /test jetonu var; elmas Jeton Noktası'na bozdurulamaz/);
    assert.equal((await me(host.session)).diamonds, had);
    assert.equal((await me(bank.session)).diamonds, 0);
  });
});
