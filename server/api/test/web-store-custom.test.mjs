// Web mağazası, "Daha fazla satın al" (owners, 17 Dec 2026): an amount above the packages, typed as coins or TL, priced
// by the server at the store's rate (1.000 jeton = 253,00 TL by default), +5% gift coins above 100.000. The rules
// (rounding never gives more than paid, bounds, risky changes), then the store: the catalog, a tampered quote, the
// least and most amounts, crediting with the gift, the two-person refund taking both back, the page, switching it off.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import { startApi } from './harness.mjs';
import { CUSTOM_CODE, DEFAULT_SETTINGS, RuleError, applyChange, customBonusOf, customCoinsFor, customMax, customOpen, customPriceOf, customQuote, packageOf, riskyChange, settingsOf } from '../web-store-rules.mjs';
import { SECRET, TERMS, buyer, coinsOf, login, orderNow, setStore, settle, staffOf, storeCall } from './web-store-kit.mjs';

const refused = (fn, re) => assert.throws(fn, (e) => e instanceof RuleError && (!re || re.test(e.message)), String(re ?? ''));
const C = DEFAULT_SETTINGS.custom;

describe('Daha fazla satın al: kurallar', () => {
  test('varsayılan: 1.000 jeton 253,00 TL, en az 100.001 jeton, 100.000 üstüne %5', () => {
    assert.deepEqual({ ...settingsOf({}).custom }, { enabled: true, per1000Kurus: 25_300, minCoins: 100_001, bonusOverCoins: 100_000, bonusPercent: 5 });
    assert.equal(customPriceOf(C, 1000), 25_300);
    assert.equal(customPriceOf(C, 100_000), 2_530_000);
    // 100.001 jeton: 25.300,253 TL, rounded up to the kuruş.
    assert.equal(customPriceOf(C, 100_001), 2_530_026);
    assert.equal(customBonusOf(C, 100_000), 0);
    assert.equal(customBonusOf(C, 100_001), 5000);
    assert.equal(customBonusOf(C, 150_000), 7500);
    assert.equal(customBonusOf(C, 100_019), 5000);
  });

  test('yuvarlama: tutar yazılınca jeton aşağı, fiyat yukarı; ödenenden fazla jeton asla', () => {
    for (let i = 0; i < 2000; i++) {
      const kurus = 2_530_026 + Math.floor(Math.random() * 50_000_000);
      const coins = customCoinsFor(C, kurus);
      const price = customPriceOf(C, coins);
      assert.ok(price <= kurus, `${kurus}: ${coins} jeton ${price} kuruş`);
      // One more coin would cost more than typed.
      assert.ok(customPriceOf(C, coins + 1) > kurus, `${kurus}: bir jeton daha sığıyor`);
      // Never below the rate: price × 1000 ≥ coins × rate.
      assert.ok(price * 1000 >= coins * C.per1000Kurus);
    }
  });

  test('teklif: jeton ya da tutar; en az, en çok (tek işlem limiti), kapalı', () => {
    const max = 5_000_000; // 50.000 TL
    assert.deepEqual(customQuote(C, max, { coins: 150_000 }), { coins: 150_000, bonusCoins: 7500, priceKurus: 3_795_000, currency: 'TRY' });
    // 30.000 TL typed: the coins it buys and their own price (a few kuruş less).
    const q = customQuote(C, max, { kurus: 3_000_000 });
    assert.deepEqual(q, { coins: 118_577, bonusCoins: 5928, priceKurus: 2_999_999, currency: 'TRY' });
    refused(() => customQuote(C, max, { coins: 100_000 }), /En az 100\.001 jeton/);
    assert.equal(customMax(C, max), 197_628);
    refused(() => customQuote(C, max, { coins: 197_629 }), /en çok 197\.628 jeton/);
    customQuote(C, max, { coins: 197_628 });
    refused(() => customQuote(C, max, { coins: 1.5 }), /tam sayı/);
    refused(() => customQuote(C, max, { coins: '150000' }), /tam sayı/);
    refused(() => customQuote(C, max, {}), /Jeton ya da tutar/);
    refused(() => customQuote({ ...C, enabled: false }, max, { coins: 150_000 }), /kapalı/);
    // The single-order limit below the least amount: it can't be bought at all.
    assert.equal(customOpen(C, 200_000), false);
    refused(() => customQuote(C, 200_000, { coins: 100_001 }), /Tek işlem limiti/);
    assert.equal(customOpen(C, max), true);
  });

  test('ayar: sınırlar, bozuk kayıt varsayılana döner; daha çok jeton veren her değişiklik riskli', () => {
    const s = settingsOf({ custom: { per1000Kurus: 'x', bonusPercent: 99, enabled: 'yes' } });
    assert.deepEqual({ ...s.custom }, { ...C });
    refused(() => applyChange({}, { custom: { bonusPercent: 51 } }), /Hediye yüzdesi/);
    refused(() => applyChange({}, { custom: { per1000Kurus: 99 } }), /1\.000 jeton fiyatı/);
    refused(() => applyChange({}, { custom: { nope: 1 } }), /Bilinmeyen ayar: custom\.nope/);
    const base = settingsOf({});
    const after = (c) => applyChange({}, { custom: c }).next;
    for (const c of [{ per1000Kurus: 25_000 }, { minCoins: 50_000 }, { bonusOverCoins: 50_000 }, { bonusPercent: 6 }]) assert.equal(riskyChange(base, after(c)), true, JSON.stringify(c));
    for (const c of [{ per1000Kurus: 26_000 }, { minCoins: 150_000 }, { bonusOverCoins: 150_000 }, { bonusPercent: 4 }, { enabled: false }]) assert.equal(riskyChange(base, after(c)), false, JSON.stringify(c));
    const off = applyChange({}, { custom: { enabled: false } }).next;
    assert.equal(riskyChange(off, settingsOf({})), true);
  });

  test('“custom” paket kodu ayrılmış', () => {
    assert.equal(CUSTOM_CODE, 'custom');
    refused(() => packageOf({ code: 'custom', coins: 1, priceKurus: 100 }), /ayrılmış/);
    refused(() => packageOf({ code: 'custom' }, { partial: true }), /ayrılmış/);
  });
});

const h = startApi({ STORE_MOCK_SECRET: SECRET, STORE_RECONCILE_MS: '0', STORE_SETTINGS_CACHE_MS: '0', RATE_STORE_ORDERS: '1000', RATE_STORE_LOGIN: '1000' });
const q = (s, p) => h.sql.query(s, p);

/** An order body for a custom amount as the page sends it. */
const customBody = (b, coins, extra = {}) => {
  const quote = customQuote(C, 100_000_000, { coins });
  return {
    package: 'custom',
    coins,
    priceKurus: quote.priceKurus,
    bonusCoins: quote.bonusCoins,
    currency: 'TRY',
    idem: crypto.randomBytes(12).toString('hex'),
    publicNo: b.no,
    consent: { terms: true, instant: true, version: TERMS },
    lang: 'tr',
    ...extra,
  };
};
const page = async (path, cookie = '') => {
  const r = await fetch(h.base + path, { redirect: 'manual', headers: cookie ? { cookie } : {} });
  return { status: r.status, text: await r.text() };
};

let admin;
let ada;
let cookie;

describe('Daha fazla satın al: mağaza', () => {
  test('tek işlem limiti yetmezken görünmez; limit yükselince katalogda oran ve sınırlar', async () => {
    admin = await staffOf(h);
    await setStore(h, admin, { enabled: true });
    let [, cat] = await storeCall(h, 'GET', '/api/store/catalog');
    // The default single-order limit (2.000 TL) is far below 100.001 jeton.
    assert.equal(cat.custom, null);
    assert.doesNotMatch((await page('/store')).text, /Daha fazla satın al/);
    assert.equal((await page('/store/custom')).status, 404);
    await setStore(h, admin, {
      limits: { orderMaxKurus: 5_000_000, dailyKurus: 20_000_000, monthlyKurus: 50_000_000, newAccountDailyKurus: 20_000_000, kycMonthlyKurus: 0 },
      risk: { holdScore: 500, blockScore: 600 },
    });
    [, cat] = await storeCall(h, 'GET', '/api/store/catalog');
    assert.deepEqual(cat.custom, { per1000Kurus: 25_300, minCoins: 100_001, maxCoins: 197_628, bonusOverCoins: 100_000, bonusPercent: 5, currency: 'TRY' });
    ada = await buyer(h, 'Büyük Alıcı');
    cookie = await login(h, ada);
  });

  test('fiyatı ve hediyeyi sunucu hesaplar: farklı her şey 409, sınır dışı reddedilir, sipariş açılmaz', async () => {
    for (const bad of [{ priceKurus: 100 }, { bonusCoins: 99_999 }, { currency: 'USD' }, { bonusCoins: undefined }]) {
      const [st, j] = await storeCall(h, 'POST', '/api/store/orders', customBody(ada, 150_000, bad), cookie);
      assert.deepEqual([st, j.code], [409, 'price_changed'], JSON.stringify(bad));
      assert.deepEqual(j.quote, { coins: 150_000, bonusCoins: 7500, priceKurus: 3_795_000, currency: 'TRY' });
      assert.equal(j.custom.per1000Kurus, 25_300);
    }
    for (const [coins, re] of [
      [100_000, /En az 100\.001/],
      [197_629, /en çok 197\.628/],
      ['150000', /tam sayı/],
      [-5, /tam sayı/],
    ]) {
      const [st, j] = await storeCall(h, 'POST', '/api/store/orders', { ...customBody(ada, 150_000), coins }, cookie);
      assert.deepEqual([st, j.code], [409, 'custom_unavailable'], String(coins));
      assert.match(j.error, re);
    }
    assert.equal((await q('SELECT count(*)::int AS n FROM store_orders WHERE user_id = $1', [ada.user.id])).rows[0].n, 0);
  });

  test('ödenince jeton + %5 hediye bir kez yüklenir; sipariş paket gibi kayıtlı', async () => {
    const [st, o] = await storeCall(h, 'POST', '/api/store/orders', customBody(ada, 150_000), cookie);
    assert.equal(st, 200, o.error);
    assert.deepEqual([o.order.package, o.order.coins, o.order.bonusCoins, o.order.priceKurus], ['custom', 150_000, 7500, 3_795_000]);
    // No idempotency key: refused (a retry sends the same one).
    const again = await storeCall(h, 'POST', '/api/store/orders', { ...customBody(ada, 150_000), idem: undefined }, cookie);
    assert.equal(again[0], 400);
    const before = await coinsOf(h, ada.user.id);
    const paymentId = o.checkoutUrl.split('/').pop();
    await settle(h, cookie, paymentId, 'paid', { copies: 3 });
    assert.equal((await orderNow(h, cookie, o.order.no)).status, 'credited');
    assert.equal(await coinsOf(h, ada.user.id), before + 157_500);
    const row = (await q('SELECT package_id, package_code, package_rev, coins, bonus_coins, price_kurus FROM store_orders WHERE order_no = $1', [o.order.no])).rows[0];
    assert.deepEqual({ ...row, coins: Number(row.coins), bonus_coins: Number(row.bonus_coins), price_kurus: Number(row.price_kurus) }, { package_id: null, package_code: 'custom', package_rev: 0, coins: 150_000, bonus_coins: 7500, price_kurus: 3_795_000 });
    const p = (await q("SELECT product_id, coins, extra, price_tl FROM purchases WHERE user_id = $1 AND platform = 'web'", [ada.user.id])).rows[0];
    assert.deepEqual([p.product_id, Number(p.coins), Number(p.extra), Number(p.price_tl)], ['web_custom', 150_000, 7500, 37950]);
    // The panel's order list shows it like any order.
    const [sa, list] = await h.call('GET', `/api/admin/store/orders?q=${o.order.no}`, null, admin.session);
    assert.equal(sa, 200, list.error);
    assert.equal(list.orders[0].package ?? list.orders[0].packageCode, 'custom');
    // A package row can't take the code.
    const [sp, jp] = await h.call('POST', '/api/admin/store/packages', { action: 'create', package: { code: 'custom', coins: 1000, priceKurus: 25_300 }, reason: 'Deneme', confirm: true }, admin.session);
    assert.equal(sp, 400);
    assert.match(jp.error, /ayrılmış/);
  });

  test('iade iki kişiyle: jeton ve hediye birlikte geri alınır', async () => {
    const b = await buyer(h, 'İade Eden Büyük');
    const c = await login(h, b);
    const [, o] = await storeCall(h, 'POST', '/api/store/orders', customBody(b, 100_001), c);
    await settle(h, c, o.checkoutUrl.split('/').pop(), 'paid');
    assert.equal(await coinsOf(h, b.user.id), 105_001);
    const [s1, j1] = await h.call('POST', '/api/admin/store/actions/request', { orderNo: o.order.no, kind: 'refund', reason: 'Müşteri iade istedi' }, admin.session);
    assert.equal(s1, 200, j1.error);
    const second = await staffOf(h, 'İkinci Yönetici');
    const [s2, j2] = await h.call('POST', '/api/admin/store/actions/decide', { id: Number(j1.action.id), approve: true }, second.session);
    assert.equal(s2, 200, j2.error);
    assert.equal(j2.action.status, 'done', JSON.stringify(j2.action.result));
    assert.equal(await coinsOf(h, b.user.id), 0);
    assert.equal((await orderNow(h, c, o.order.no)).status, 'refunded');
  });

  test('sayfa: ana sayfada bağlantı, hesaplayıcı sayfası oranı betiğe verir; satır içi betik yok', async () => {
    const home = await page('/store');
    assert.match(home.text, /href="\/store\/custom"/);
    assert.match(home.text, /100\.001 jetondan başlayan/);
    // Every custom amount is above the gift threshold (100.001 > 100.000): the card says only the percentage.
    assert.match(home.text, /<span class="gift gift-l">[\s\S]*?%5 hediye<\/span>/);
    assert.doesNotMatch(home.text, /jetonun üstündeki alımlara/);
    const anon = await page('/store/custom');
    assert.equal(anon.status, 200);
    assert.match(anon.text, /1\.000 jeton = 253,00 TL/);
    assert.match(anon.text, /%5 hediye jeton/);
    assert.match(anon.text, /En az 100\.001 jeton, en çok 197\.628 jeton/);
    assert.doesNotMatch(anon.text, /<form class="buy"/);
    assert.match(anon.text, /login\?next=%2Fstore%2Fcustom/);
    const data = JSON.parse(/<script type="application\/json" id="sc-data">([^<]*)<\/script>/.exec(anon.text)[1]);
    assert.deepEqual(data.custom, { per1000Kurus: 25_300, minCoins: 100_001, maxCoins: 197_628, bonusOverCoins: 100_000, bonusPercent: 5, currency: 'TRY' });
    for (const m of anon.text.matchAll(/<script\b[^>]*>/gi)) assert.ok(/\bsrc="\/store\/assets\//.test(m[0]) || /type="application\/json"/.test(m[0]), m[0]);
    const signed = await page('/store/custom', cookie);
    assert.match(signed.text, /<form class="buy" novalidate data-package="custom"/);
    assert.match(signed.text, /data-valid="0"/);
    // A failed custom order's "try again" goes back to this page.
    const [, o] = await storeCall(h, 'POST', '/api/store/orders', customBody(ada, 120_000), cookie);
    await settle(h, cookie, o.checkoutUrl.split('/').pop(), 'failed');
    await orderNow(h, cookie, o.order.no);
    assert.match((await page(`/store/order/${o.order.no}`, cookie)).text, /href="\/store\/custom">Tekrar dene/);
  });

  test('panelden: hediyeyi artırmak riskli (süper yönetici, onay); kapatınca sayfa ve sipariş kapanır', async () => {
    const [, view] = await h.call('GET', '/api/admin/store/settings', null, admin.session);
    assert.equal(view.settings.custom.bonusPercent, 5);
    const [s1, j1] = await h.call('POST', '/api/admin/store/settings', { changes: { custom: { bonusPercent: 10 } }, reason: 'Kampanya', baseV: view.v }, admin.session);
    assert.deepEqual([s1, j1.code], [409, 'confirm_required']);
    // Lowering the gift is not risky.
    const [s2, j2] = await h.call('POST', '/api/admin/store/settings', { changes: { custom: { bonusPercent: 4 } }, reason: 'Düşür', baseV: view.v }, admin.session);
    assert.equal(s2, 200, j2.error);
    // The old quote (5%) is now a price_changed with the new one.
    const [s3, j3] = await storeCall(h, 'POST', '/api/store/orders', customBody(ada, 150_000), cookie);
    assert.deepEqual([s3, j3.code, j3.quote.bonusCoins], [409, 'price_changed', 6000]);
    await setStore(h, admin, { custom: { enabled: false } });
    const [, cat] = await storeCall(h, 'GET', '/api/store/catalog');
    assert.equal(cat.custom, null);
    assert.equal((await page('/store/custom')).status, 404);
    const [s4, j4] = await storeCall(h, 'POST', '/api/store/orders', customBody(ada, 150_000), cookie);
    assert.deepEqual([s4, j4.code], [409, 'custom_unavailable']);
    await setStore(h, admin, { custom: { enabled: true, bonusPercent: 5 } });
  });
});
