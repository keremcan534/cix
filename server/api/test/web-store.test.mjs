// Web mağazası (web-store*.mjs, docs/WEB_MAGAZA.md) with the mock provider: signing in with the code the app shows,
// the server's prices only, the provider's word only (never the browser's), one crediting however many webhooks come,
// signatures and replays, limits under concurrent orders, refunds and chargebacks.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import { startApi } from './harness.mjs';
import { mockSignature } from '../payments/mock.mjs';
import { SECRET, buyer, codeOf, coinsOf, login, order, orderBody, orderNow, pkg, setStore, settle, staffOf, storeCall, until } from './web-store-kit.mjs';

const h = startApi({ STORE_MOCK_SECRET: SECRET, STORE_RECONCILE_MS: '0', STORE_SETTINGS_CACHE_MS: '0', RATE_STORE_ORDERS: '1000', RATE_STORE_LOGIN: '1000' });
const q = (s, p) => h.sql.query(s, p);

/** A webhook as the mock provider signs it, sent straight to the API. */
async function hook(body, { t = Math.floor(Date.now() / 1000), secret = SECRET, sig } = {}) {
  const raw = JSON.stringify(body);
  const r = await fetch(`${h.base}/api/store/webhook/mock`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-mock-signature': sig ?? mockSignature(raw, t, secret) }, body: raw });
  return [r.status, await r.json()];
}

let admin;
let cookie;
let ada;

describe('Web mağazası: giriş', () => {
  test('mağaza kapalı başlar; katalog yalnız satıştaki ve limit içindeki paketleri gösterir', async () => {
    const [st, cat] = await storeCall(h, 'GET', '/api/store/catalog');
    assert.equal(st, 200);
    assert.deepEqual([cat.store.open, cat.store.reason], [false, 'disabled']);
    // 15.000 jeton and up wait for the provider's approval: off, and over the 2.000 TL single-order limit.
    assert.deepEqual(
      cat.packages.map((p) => [p.code, p.coins, p.priceKurus]),
      [
        ['500', 500, 10000],
        ['1000', 1000, 20000],
        ['2500', 2500, 50000],
        ['5000', 5000, 100000],
        ['10000', 10000, 200000],
      ],
    );
    assert.equal(cat.legal.approved, false);
  });

  test('uygulamaya gelen kodla giriş; yanlış kod, tekrar kullanılan kod, başka sitenin isteği', async () => {
    ada = await buyer(h, 'Ada Yılmaz');
    // No account behind the number.
    assert.equal((await storeCall(h, 'POST', '/api/store/login/start', { publicNo: '999999999999' }))[0], 404);
    // Another site's page can't sign anyone in: no X-Store-Request, or another Origin.
    assert.equal((await storeCall(h, 'POST', '/api/store/login/start', { publicNo: ada.no }, '', { 'x-store-request': '' }))[0], 403);
    assert.equal((await storeCall(h, 'POST', '/api/store/login/start', { publicNo: ada.no }, '', { origin: 'https://evil.example' }))[0], 403);
    const [s1, j1] = await storeCall(h, 'POST', '/api/store/login/start', { publicNo: ada.no });
    assert.equal(s1, 200, j1.error);
    // Before signing in: the name masked, the code only in the app (Mesajlar › Similar Ekibi).
    assert.equal(j1.account.name, 'A** Y*****');
    const code = await codeOf(h, ada.user.id);
    assert.match(code, /^\d{6}$/);
    const wrong = code === '000000' ? '111111' : '000000';
    const [s2, j2] = await storeCall(h, 'POST', '/api/store/login/verify', { challenge: j1.challenge, code: wrong });
    assert.deepEqual([s2, j2.code, j2.triesLeft], [401, 'wrong_code', 4]);
    const [s3, j3, set] = await storeCall(h, 'POST', '/api/store/login/verify', { challenge: j1.challenge, code });
    assert.equal(s3, 200, j3.error);
    assert.equal(j3.account.publicNo, ada.no);
    assert.match(set, /sc_store=[A-Za-z0-9_-]{40,}; Path=\/; HttpOnly; SameSite=Lax/);
    cookie = `sc_store=${/sc_store=([^;]+)/.exec(set)[1]}`;
    // Once only.
    assert.equal((await storeCall(h, 'POST', '/api/store/login/verify', { challenge: j1.challenge, code }))[0], 410);
    const [s4, me] = await storeCall(h, 'GET', '/api/store/me', null, cookie);
    assert.equal(s4, 200, me.error);
    assert.deepEqual([me.account.name, me.account.publicNo], ['Ada Yılmaz', ada.no]);
    // The person is told in the app, and the session is in Cihazlarım as "Web mağazası".
    // The notice is written just after the answer.
    const told = async () => (await q("SELECT title FROM team_notices WHERE target = $1 AND ref LIKE 'store-login-ok:%'", [ada.user.id])).rowCount;
    for (let i = 0; i < 50 && !(await told()); i++) await new Promise((r) => setTimeout(r, 100));
    assert.equal(await told(), 1);
    const ses = await q("SELECT device, scope FROM sessions WHERE user_id = $1 AND scope = 'store'", [ada.user.id]);
    assert.deepEqual(ses.rows, [{ device: 'Web mağazası', scope: 'store' }]);
  });

  test('mağaza oturumu uygulamanın hiçbir ucunda geçmez', async () => {
    const token = cookie.split('=')[1];
    assert.equal((await h.call('GET', '/api/me', null, token))[0], 401);
    assert.equal((await h.call('GET', '/api/sanctions/mine', null, token))[0], 401);
    // And an app session isn't a store session.
    assert.equal((await storeCall(h, 'GET', '/api/store/me', null, `sc_store=${ada.session}`))[0], 401);
  });

  test('beş yanlış kod: kod biter', async () => {
    const b = await buyer(h, 'Deneme Kişi');
    const [, j] = await storeCall(h, 'POST', '/api/store/login/start', { publicNo: b.no });
    const code = await codeOf(h, b.user.id);
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) assert.equal((await storeCall(h, 'POST', '/api/store/login/verify', { challenge: j.challenge, code: wrong }))[0], 401);
    assert.equal((await storeCall(h, 'POST', '/api/store/login/verify', { challenge: j.challenge, code }))[0], 410);
  });
});

describe('Web mağazası: sipariş ve ödeme', () => {
  test('kapalı mağaza sipariş almaz; açmak süper yönetici ve onay ister', async () => {
    const p = await pkg(h, '500');
    const [st, j] = await storeCall(h, 'POST', '/api/store/orders', orderBody(p, ada), cookie);
    assert.deepEqual([st, j.code], [503, 'store_closed']);
    admin = await staffOf(h);
    const user = await h.account('Sıradan');
    assert.equal((await h.call('GET', '/api/admin/store/settings', null, user.session))[0], 403);
    const [, view] = await h.call('GET', '/api/admin/store/settings', null, admin.session);
    assert.deepEqual(
      view.providers.map((x) => [x.name, x.usable, x.sandbox]),
      // Stripe is there too, but without its keys it can't take payments.
      [['mock', true, true], ['stripe', false, false]],
    );
    const [s2, j2] = await h.call('POST', '/api/admin/store/settings', { changes: { enabled: true }, reason: 'Test', baseV: view.v }, admin.session);
    assert.deepEqual([s2, j2.code], [409, 'confirm_required']);
    await setStore(h, admin, { enabled: true });
    const [, cat] = await storeCall(h, 'GET', '/api/store/catalog');
    assert.deepEqual([cat.store.open, cat.store.sandbox], [true, true]);
  });

  test('risk: yeni hesaplar aynı adresten alınca ödenen sipariş incelemeye alınır', async () => {
    // Every test account is new and orders from 127.0.0.1: three accounts from one address is a risk (riskOf).
    const accts = [];
    for (const n of ['Risk Bir', 'Risk İki', 'Risk Üç']) {
      const b = await buyer(h, n);
      accts.push({ b, c: await login(h, b) });
    }
    const p = await pkg(h, '500');
    const os = [];
    for (const { b, c } of accts) os.push(await order(h, c, p, b));
    const last = accts.at(-1);
    await settle(h, last.c, os.at(-1).paymentId, 'paid');
    const x = await orderNow(h, last.c, os.at(-1).order.no);
    assert.equal(x.status, 'held');
    const r = (await q('SELECT hold_reason, risk_score, risk_flags FROM store_orders WHERE order_no = $1', [os.at(-1).order.no])).rows[0];
    assert.equal(r.hold_reason, 'risk');
    assert.ok(r.risk_flags.includes('shared_ip') && r.risk_flags.includes('new_account_1d'), r.risk_flags.join());
    // The buyer sees only that it is being checked, never why.
    assert.equal(x.failReason, null);
    // The rest of this file's buyers are such accounts too: the thresholds go up for them.
    await setStore(h, admin, { risk: { holdScore: 500, blockScore: 600 } });
  });

  test('fiyatı sunucu belirler: gösterilenden farklı her şey 409 ve sipariş açılmaz', async () => {
    const p = await pkg(h, '1000');
    for (const bad of [{ priceKurus: 100 }, { coins: 100000 }, { currency: 'USD' }, { bonusCoins: 50 }]) {
      const [st, j] = await storeCall(h, 'POST', '/api/store/orders', orderBody(p, ada, bad), cookie);
      assert.deepEqual([st, j.code], [409, 'price_changed'], JSON.stringify(bad));
      assert.equal(j.package.priceKurus, 20000);
    }
    // Consent, the terms' version, the account the page showed, a package that isn't on sale.
    assert.equal((await storeCall(h, 'POST', '/api/store/orders', orderBody(p, ada, { consent: { terms: true } }), cookie))[1].code, 'consent_required');
    assert.equal((await storeCall(h, 'POST', '/api/store/orders', orderBody(p, ada, { consent: { terms: true, instant: true, version: 'eski' } }), cookie))[1].code, 'terms_changed');
    assert.equal((await storeCall(h, 'POST', '/api/store/orders', orderBody(p, ada, { publicNo: '123456789012' }), cookie))[1].code, 'account_changed');
    assert.equal((await storeCall(h, 'POST', '/api/store/orders', orderBody({ ...p, code: '500000', priceKurus: 10000000, coins: 500000 }, ada), cookie))[1].code, 'package_unavailable');
    assert.equal((await q('SELECT count(*)::int AS n FROM store_orders WHERE user_id = $1', [ada.user.id])).rows[0].n, 0);
  });

  test('yaş ve doğum tarihi: 18 altı ve doğum tarihi olmayan alamaz', async () => {
    // The year in Türkiye, as the shop counts ages: by the UTC year this buyer was 18 in the first three hours of a new year.
    const year = Number(new Date().toLocaleString('en', { timeZone: 'Europe/Istanbul', year: 'numeric' }));
    const young = await buyer(h, 'Genç Biri', { birth: `${year - 17}-01-01` });
    const yc = await login(h, young);
    const p = await pkg(h, '500');
    assert.deepEqual((await storeCall(h, 'POST', '/api/store/orders', orderBody(p, young), yc)).slice(0, 2).map((x, i) => (i ? x.code : x)), [403, 'age']);
    await q('UPDATE users SET birth_date = NULL WHERE id = $1', [young.user.id]);
    assert.equal((await storeCall(h, 'POST', '/api/store/orders', orderBody(p, young), yc))[1].code, 'birth_date_required');
  });

  test('kimlik doğrulaması (KYC): 30 günlük toplam eşiği geçen alım önce onaylı kimlik ister; eşik panelden', async () => {
    await setStore(h, admin, { limits: { kycMonthlyKurus: 15000 } });
    const b = await buyer(h, 'Kimlik Bekleyen');
    const c = await login(h, b);
    await order(h, c, await pkg(h, '500'), b);
    const p = await pkg(h, '1000');
    const [st, j] = await storeCall(h, 'POST', '/api/store/orders', orderBody(p, b), c);
    assert.deepEqual([st, j.code, j.limitKurus], [403, 'kyc_required', 15000]);
    assert.match(j.error, /150,00 TL üstü alım için önce uygulamada Ben › Kimlik Doğrulamam/);
    assert.equal((await q('SELECT count(*)::int AS n FROM store_orders WHERE user_id = $1', [b.user.id])).rows[0].n, 1);
    // An approved ID check (verify.mjs) opens it; one still in review does not.
    await q("INSERT INTO identity_checks (user_id, kind, status, consent_version) VALUES ($1, 'id', 'review', 'test')", [b.user.id]);
    assert.equal((await storeCall(h, 'POST', '/api/store/orders', orderBody(p, b), c))[1].code, 'kyc_required');
    await q("UPDATE identity_checks SET status = 'approved', decided_at = now() WHERE user_id = $1", [b.user.id]);
    await order(h, c, p, b);
    // Turning it off is loosening a safeguard: a super admin's, confirmed.
    const [, view] = await h.call('GET', '/api/admin/store/settings', null, admin.session);
    const [s0, j0] = await h.call('POST', '/api/admin/store/settings', { changes: { limits: { kycMonthlyKurus: 0 } }, reason: 'Kapat', baseV: view.v }, admin.session);
    assert.deepEqual([s0, j0.code], [409, 'confirm_required']);
    await setStore(h, admin, { limits: { kycMonthlyKurus: 1_000_000 } });
  });

  test('tarayıcının dönüşü tek başına yüklemez; sağlayıcı “ödendi” deyince bir kez yüklenir', async () => {
    const p = await pkg(h, '500');
    const before = await coinsOf(h, ada.user.id);
    const o = await order(h, cookie, p, ada);
    assert.equal(o.order.status, 'pending');
    assert.match(o.checkoutUrl, /\/store\/mock-checkout\/mpay_/);
    // The buyer comes back without paying: the provider says pending, nothing is credited.
    const back = await orderNow(h, cookie, o.order.no);
    assert.equal(back.status, 'pending');
    assert.equal(await coinsOf(h, ada.user.id), before);
    // Paid, but the webhook never comes: the return page asks the provider (server to server) and credits.
    await settle(h, cookie, o.paymentId, 'paid', { webhook: 'none' });
    await new Promise((r) => setTimeout(r, 5100));
    const done = await orderNow(h, cookie, o.order.no);
    assert.equal(done.status, 'credited');
    assert.equal(await coinsOf(h, ada.user.id), before + 500);
    const pr = (await q("SELECT platform, product_id, sandbox, coins, price_tl FROM purchases WHERE user_id = $1 AND platform = 'web'", [ada.user.id])).rows;
    assert.deepEqual(pr, [{ platform: 'web', product_id: 'web_500', sandbox: true, coins: '500', price_tl: '100.00' }]);
    // Test money: the mock's coins are play money (channel test), as any test purchase's.
    const lots = (await q("SELECT channel, amount FROM coin_lots WHERE user_id = $1 AND ref = $2", [ada.user.id, `web:${(await q('SELECT id FROM store_orders WHERE order_no = $1', [o.order.no])).rows[0].id}`])).rows;
    assert.deepEqual(lots, [{ channel: 'test', amount: '500' }]);
    // Its receipt and history.
    const [rs, rj] = await storeCall(h, 'GET', `/api/store/receipt?no=${o.order.no}`, null, cookie);
    assert.equal(rs, 200, rj.error);
    assert.equal(rj.receipt.coins, 500);
    assert.ok(rj.receipt.transaction.startsWith('mpay_'));
    const [, hist] = await storeCall(h, 'GET', '/api/store/orders', null, cookie);
    assert.equal(hist.orders[0].no, o.order.no);
  });

  test('aynı ödeme bildirimi 100 kez (ve 5 farklı kimlikle) gelse de jeton bir kez yüklenir', async () => {
    const p = await pkg(h, '1000');
    const before = await coinsOf(h, ada.user.id);
    const o = await order(h, cookie, p, ada);
    await settle(h, cookie, o.paymentId, 'paid', { webhook: 'now', copies: 100, variants: 5 });
    const done = await orderNow(h, cookie, o.order.no);
    assert.equal(done.status, 'credited');
    assert.equal(await coinsOf(h, ada.user.id), before + 1000);
    const id = (await q('SELECT id FROM store_orders WHERE order_no = $1', [o.order.no])).rows[0].id;
    const hooks = (await q('SELECT outcome, count(*)::int AS n FROM store_webhook_events WHERE order_id = $1 GROUP BY outcome ORDER BY outcome', [id])).rows;
    // 5 different events, each recorded once; 495 copies answered without doing anything.
    assert.equal(hooks.reduce((s, x) => s + x.n, 0), 5);
    assert.equal((await q("SELECT count(*)::int AS n FROM ledger WHERE ref = $1", [`web:${id}`])).rows[0].n, 1);
  });

  test('imzasız, yanlış imzalı ve eski (tekrar oynatılan) bildirim reddedilir ve kaydedilir', async () => {
    const p = await pkg(h, '500');
    const o = await order(h, cookie, p, ada);
    const body = { id: `evt_${crypto.randomBytes(8).toString('hex')}`, type: 'payment.succeeded', created: Math.floor(Date.now() / 1000), data: { status: 'paid', paymentId: o.paymentId, orderRef: o.order.no, amountKurus: 10000, currency: 'TRY', sandbox: true } };
    assert.equal((await hook(body, { sig: '' }))[0], 401);
    assert.equal((await hook(body, { secret: 'baska-bir-anahtar' }))[0], 401);
    assert.equal((await hook(body, { t: Math.floor(Date.now() / 1000) - 3600 }))[0], 401);
    const rej = (await q("SELECT count(*)::int AS n FROM store_webhook_events WHERE outcome = 'rejected'")).rows[0].n;
    assert.ok(rej >= 3);
    // A correctly signed "paid" for a payment the provider doesn't call paid: checked with the provider, not credited.
    const [st, j] = await hook(body);
    assert.equal(st, 200, j.error);
    assert.deepEqual(j.results, ['unconfirmed']);
    assert.equal((await orderNow(h, cookie, o.order.no)).status, 'pending');
  });

  test('aynı istek kimliğiyle 20 eşzamanlı sipariş tek sipariş; açık sipariş sınırı yarışta da tutar', async () => {
    const b = await buyer(h, 'Eş Zamanlı');
    const c = await login(h, b);
    const p = await pkg(h, '500');
    const body = orderBody(p, b);
    const same = await Promise.all(Array.from({ length: 20 }, () => storeCall(h, 'POST', '/api/store/orders', body, c)));
    assert.ok(same.every(([st]) => st === 200));
    assert.equal(new Set(same.map(([, j]) => j.order.no)).size, 1);
    const many = await Promise.all(Array.from({ length: 10 }, () => storeCall(h, 'POST', '/api/store/orders', orderBody(p, b), c)));
    // At most 3 open orders (one is already open from above).
    assert.equal(many.filter(([st]) => st === 200).length, 2);
    assert.ok(many.filter(([st]) => st !== 200).every(([st, j]) => st === 409 && j.code === 'too_many_open'));
    assert.equal((await q("SELECT count(*)::int AS n FROM store_orders WHERE user_id = $1", [b.user.id])).rows[0].n, 3);
  });

  test('farklı tutar ödenirse jeton yüklenmez: beklemeye alınır ve incelemeye düşer', async () => {
    const b = await buyer(h, 'Tutar Farkı');
    const c = await login(h, b);
    const p = await pkg(h, '500');
    const o = await order(h, c, p, b);
    await settle(h, c, o.paymentId, 'paid', { amountKurus: 100 });
    const x = await orderNow(h, c, o.order.no);
    assert.deepEqual([x.status, x.held], ['held', true]);
    assert.equal(await coinsOf(h, b.user.id), 0);
    const r = (await q("SELECT o.hold_reason, v.kind FROM store_orders o JOIN store_reviews v ON v.order_id = o.id WHERE o.order_no = $1", [o.order.no])).rows;
    assert.deepEqual(r, [{ hold_reason: 'amount_mismatch', kind: 'mismatch' }]);
  });

  test('iade iki kişiyle: biri ister, başkası onaylar; jetonlar geri alınır', async () => {
    const b = await buyer(h, 'İade Alıcı');
    const c = await login(h, b);
    const o = await order(h, c, await pkg(h, '500'), b);
    await settle(h, c, o.paymentId, 'paid');
    assert.equal((await orderNow(h, c, o.order.no)).status, 'credited');
    assert.equal(await coinsOf(h, b.user.id), 500);
    const [s1, j1] = await h.call('POST', '/api/admin/store/actions/request', { orderNo: o.order.no, kind: 'refund', reason: 'Müşteri iade istedi' }, admin.session);
    assert.equal(s1, 200, j1.error);
    assert.equal(j1.action.status, 'pending');
    // Nobody approves their own request.
    const [s2, j2] = await h.call('POST', '/api/admin/store/actions/decide', { id: Number(j1.action.id), approve: true }, admin.session);
    assert.deepEqual([s2, j2.code], [403, 'same_person']);
    const second = await staffOf(h, 'İkinci Yönetici');
    const [s3, j3] = await h.call('POST', '/api/admin/store/actions/decide', { id: Number(j1.action.id), approve: true }, second.session);
    assert.equal(s3, 200, j3.error);
    assert.equal(j3.action.status, 'done', JSON.stringify(j3.action.result));
    assert.equal((await orderNow(h, c, o.order.no)).status, 'refunded');
    assert.equal(await coinsOf(h, b.user.id), 0);
    // The provider's own refund webhook arrives after: nothing more happens.
    await new Promise((r) => setTimeout(r, 600));
    assert.equal(await coinsOf(h, b.user.id), 0);
    assert.equal((await q("SELECT status FROM purchases WHERE user_id = $1", [b.user.id])).rows[0].status, 'refunded');
  });

  test('harcanmış jetonla iade: incelemeye düşer, sonra iki kişiyle bakiyeden geri alınır', async () => {
    const b = await buyer(h, 'Harcayan Alıcı');
    const c = await login(h, b);
    const o = await order(h, c, await pkg(h, '500'), b);
    await settle(h, c, o.paymentId, 'paid');
    assert.equal((await orderNow(h, c, o.order.no)).status, 'credited');
    // 300 of them spent (as a gift or a shop buy would).
    await h.debit(b.user.id, 300);
    await settle(h, c, o.paymentId, 'chargeback');
    assert.equal((await orderNow(h, c, o.order.no)).status, 'chargeback');
    assert.equal(await coinsOf(h, b.user.id), 0);
    const rv = (await q("SELECT r.* FROM store_reviews r JOIN store_orders o ON o.id = r.order_id WHERE o.order_no = $1", [o.order.no])).rows[0];
    assert.deepEqual([rv.kind, Number(rv.coins_recovered), Number(rv.coins_missing)], ['chargeback', 200, 300]);
    // Later the buyer has coins again: staff take the missing 300 back, two people.
    await h.credit(b.user.id, 1000);
    const [s1, j1] = await h.call('POST', '/api/admin/store/actions/request', { orderNo: o.order.no, kind: 'recover', reason: 'Ters ibraz: harcanan jeton', reviewId: Number(rv.id), amount: 400 }, admin.session);
    assert.deepEqual([s1, j1.code], [409, 'over_missing']);
    const [s2, j2] = await h.call('POST', '/api/admin/store/actions/request', { orderNo: o.order.no, kind: 'recover', reason: 'Ters ibraz: harcanan jeton', reviewId: Number(rv.id), amount: 300 }, admin.session);
    assert.equal(s2, 200, j2.error);
    const second = await staffOf(h, 'Onaylayan');
    const [s3, j3] = await h.call('POST', '/api/admin/store/actions/decide', { id: Number(j2.action.id), approve: true }, second.session);
    assert.equal(s3, 200, j3.error);
    assert.deepEqual([j3.action.status, j3.action.result.taken], ['done', 300]);
    assert.equal(await coinsOf(h, b.user.id), 700);
  });

  test('acil durdurma: yeni sipariş yok, gelen ödeme bekletilir; kaldırılınca iki kişiyle yüklenir', async () => {
    const b = await buyer(h, 'Acil Alıcı');
    const c = await login(h, b);
    const o = await order(h, c, await pkg(h, '500'), b);
    const [s1, j1] = await h.call('POST', '/api/admin/store/emergency', { on: true, reason: 'Şüpheli hareket' }, admin.session);
    assert.equal(s1, 200, j1.error);
    assert.equal((await storeCall(h, 'POST', '/api/store/orders', orderBody(await pkg(h, '500'), b), c))[1].code, 'store_closed');
    await settle(h, c, o.paymentId, 'paid');
    const x = await orderNow(h, c, o.order.no);
    assert.equal(x.status, 'held');
    assert.equal(await coinsOf(h, b.user.id), 0);
    // Turning it off: a super admin, confirmed.
    const [s2, j2] = await h.call('POST', '/api/admin/store/emergency', { on: false, reason: 'Kontrol edildi' }, admin.session);
    assert.deepEqual([s2, j2.code], [409, 'confirm_required']);
    assert.equal((await h.call('POST', '/api/admin/store/emergency', { on: false, reason: 'Kontrol edildi', confirm: true }, admin.session))[0], 200);
    const [s3, j3] = await h.call('POST', '/api/admin/store/actions/request', { orderNo: o.order.no, kind: 'release', reason: 'Ödeme doğru' }, admin.session);
    assert.equal(s3, 200, j3.error);
    const second = await staffOf(h, 'Serbest Bırakan');
    const [, j4] = await h.call('POST', '/api/admin/store/actions/decide', { id: Number(j3.action.id), approve: true }, second.session);
    assert.equal(j4.action.status, 'done', JSON.stringify(j4.action.result));
    assert.equal((await orderNow(h, c, o.order.no)).status, 'credited');
    assert.equal(await coinsOf(h, b.user.id), 500);
  });

  test('geç gelen bildirim ve mutabakat: webhook gelmeyen ödeme sağlayıcıya sorularak bulunur', async () => {
    const b = await buyer(h, 'Geç Bildirim');
    const c = await login(h, b);
    const o = await order(h, c, await pkg(h, '500'), b);
    await settle(h, c, o.paymentId, 'paid', { webhook: 'late', delayMs: 300 });
    await until(async () => (await q('SELECT status FROM store_orders WHERE order_no = $1', [o.order.no])).rows[0].status === 'credited');
    assert.equal(await coinsOf(h, b.user.id), 500);
  });

  test('yetkisiz bakiye değişikliği: alıcı ve sıradan hesap yönetim uçlarına giremez, sahte sağlayıcı yok', async () => {
    const user = await h.account('Meraklı');
    for (const [m, p] of [
      ['POST', '/api/admin/store/actions/request'],
      ['POST', '/api/admin/store/settings'],
      ['POST', '/api/admin/store/packages'],
      ['GET', '/api/admin/store/orders'],
    ])
      assert.equal((await h.call(m, p, m === 'GET' ? null : {}, user.session))[0], 403, p);
    // A provider this server doesn't have.
    const r = await fetch(`${h.base}/api/store/webhook/iyzico`, { method: 'POST', body: '{}' });
    assert.equal(r.status, 404);
  });
});
