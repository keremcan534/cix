// Web mağazası, gift coins on the pages (owners, 17 Dec 2026): every card package gives 5% gift coins (its bonus_coins,
// set in the panel) and "Daha fazla satın al" its own percentage (custom.bonusPercent). The pages read both, never a
// number of their own: the home page's band ("Kartla alımlarda %5 hediye jeton"), each package's gold ribbon and
// total, the package page's summary, the order page, the receipt and the history; the home page's "Daha fazla satın
// al" card and the custom page filled in from it (?coins=). A package changed in the panel changes the pages.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import { startApi } from './harness.mjs';
import { DEFAULT_SETTINGS, customQuote, giftPctOf, packsGiftPct } from '../web-store-rules.mjs';
import { SECRET, TERMS, buyer, login, order, orderNow, pkg, setStore, settle, staffOf, storeCall } from './web-store-kit.mjs';

describe('Hediye yüzdesi', () => {
  test('paketin hediyesi jetonunun temiz bir yüzdesiyse yüzde, değilse yok', () => {
    assert.equal(giftPctOf(1000, 50), 5);
    assert.equal(giftPctOf(7500, 375), 5);
    assert.equal(giftPctOf(100_000, 7000), 7);
    assert.equal(giftPctOf(150_001, 10_500), 7); // %7, aşağı yuvarlanmış
    assert.equal(giftPctOf(2000, 150), 7.5);
    assert.equal(giftPctOf(1000, 0), null);
    assert.equal(giftPctOf(0, 50), null);
    assert.equal(giftPctOf(100_000, 5123), null); // %5,123: bir ondalıkla yazılamaz
  });

  test('bant: hepsi aynı yüzdeyse o yüzde, farklıysa 0, hiç hediye yoksa null', () => {
    assert.equal(packsGiftPct([{ coins: 1000, bonusCoins: 50 }, { coins: 100_000, bonusCoins: 5000 }]), 5);
    assert.equal(packsGiftPct([{ coins: 1000, bonusCoins: 50 }, { coins: 2500, bonusCoins: 0 }]), 0);
    assert.equal(packsGiftPct([{ coins: 1000, bonusCoins: 50 }, { coins: 2500, bonusCoins: 250 }]), 0);
    assert.equal(packsGiftPct([{ coins: 1000, bonusCoins: 0 }]), null);
    assert.equal(packsGiftPct([]), null);
  });
});

const h = startApi({ STORE_MOCK_SECRET: SECRET, STORE_RECONCILE_MS: '0', STORE_SETTINGS_CACHE_MS: '0', RATE_STORE_ORDERS: '1000', RATE_STORE_LOGIN: '1000' });

const page = async (path, cookie = '') => {
  const r = await fetch(h.base + path, { redirect: 'manual', headers: cookie ? { cookie } : {} });
  return { status: r.status, text: await r.text() };
};
const dataOf = (text) => JSON.parse(/<script type="application\/json" id="sc-data">([^<]*)<\/script>/.exec(text)[1]);
/** The panel's package change (POST /api/admin/store/packages, update), confirmed. */
const updatePack = async (code, changes) => {
  const id = Number((await h.sql.query('SELECT id FROM store_packages WHERE code = $1', [code])).rows[0].id);
  const [st, j] = await h.call('POST', '/api/admin/store/packages', { action: 'update', id, package: changes, reason: 'Hediye denemesi', confirm: true }, admin.session);
  assert.equal(st, 200, j.error);
};

let admin;
let ada;
let cookie;

describe('Hediye jetonu: sayfalar', () => {
  test('canlıdaki gibi: her pakette %5 hediye, 1.000 jeton 253 TL', async () => {
    admin = await staffOf(h);
    await setStore(h, admin, {
      enabled: true,
      limits: { orderMaxKurus: 5_000_000, dailyKurus: 20_000_000, monthlyKurus: 50_000_000, newAccountDailyKurus: 20_000_000, kycMonthlyKurus: 0 },
      risk: { holdScore: 500, blockScore: 600 },
    });
    await h.sql.query('UPDATE store_packages SET active = false, retired_at = now()');
    for (const [i, coins] of [1000, 2500, 7500, 100_000].entries()) {
      await h.sql.query(
        `INSERT INTO store_packages (code, coins, bonus_coins, price_kurus, currency, active, sort) VALUES ($1, $2, $3, $4, 'TRY', true, $5)
          ON CONFLICT (code) DO UPDATE SET coins = EXCLUDED.coins, bonus_coins = EXCLUDED.bonus_coins, price_kurus = EXCLUDED.price_kurus, active = true, retired_at = NULL, sort = EXCLUDED.sort`,
        [String(coins), coins, coins / 20, coins * 25.3, i],
      );
    }
    assert.equal((await pkg(h, '1000')).bonusCoins, 50);
    ada = await buyer(h, 'Hediye Alıcı');
    cookie = await login(h, ada);
  });

  test('ana sayfa: %5 bandı, her pakette hediye şeridi ve toplam, oran satırı', async () => {
    const home = (await page('/store')).text;
    assert.match(home, /<div class="gift-band">[\s\S]*?Kartla alımlarda %5 hediye jeton/);
    assert.match(home, /<span class="gift"><svg[^>]*>[\s\S]*?<\/svg><span>\+50 hediye<\/span><\/span>/);
    assert.match(home, /\+5\.000 hediye/);
    assert.match(home, /Toplam <b>1\.050<\/b> jeton/);
    assert.match(home, /Toplam <b>105\.000<\/b> jeton/);
    // Gift coins are on top of the price: the rate line stays.
    assert.match(home, /1\.000 jeton = 253,00 TL/);
    const en = (await page('/store?lang=en')).text;
    assert.match(en, /5% gift coins on card purchases/);
    assert.match(en, /\+50 gift</);
    assert.match(en, /<b>1,050<\/b> coins in total/);
  });

  test('paket sayfası: hediye şeridi, toplam ve özette hediye satırı', async () => {
    const p = (await page('/store/package/1000', cookie)).text;
    assert.match(p, /<p class="pk-gift"><span class="gift">[\s\S]*?\+50 hediye jeton/);
    assert.match(p, /Hesabına toplam <b>1\.050<\/b> jeton yüklenir\./);
    assert.match(p, /<div><dt>Paket<\/dt><dd>1\.000 jeton<\/dd><\/div>/);
    assert.match(p, /<div class="line-gift"><dt>Hediye jeton \(%5\)<\/dt><dd>\+50 jeton<\/dd><\/div>/);
    assert.match(p, /<dt>Hesabına yüklenecek<\/dt><dd>1\.050 jeton<\/dd>/);
    assert.match(p, /<div class="line-total"><dt>Ödenecek<\/dt><dd>253,00 TL<\/dd><\/div>/);
    assert.match(p, /data-coins="1000" data-bonus="50"/);
    assert.match(p, /<meta property="og:title" content="1\.000 jeton \+50 hediye, 253,00 TL">/);
  });

  test('panelden değişince sayfa da değişir: farklı yüzdede bant yüzdesiz, hediyesiz pakette şerit yok', async () => {
    await updatePack('1000', { bonusCoins: 70 });
    let home = (await page('/store')).text;
    assert.match(home, /\+70 hediye/);
    assert.match(home, /Toplam <b>1\.070<\/b> jeton/);
    assert.match(home, /<strong>Kartla alımlarda hediye jeton<\/strong>/);
    assert.match((await page('/store/package/1000', cookie)).text, /Hediye jeton \(%7\)<\/dt><dd>\+70 jeton/);
    await updatePack('1000', { bonusCoins: 33 });
    assert.match((await page('/store/package/1000', cookie)).text, /<dt>Hediye jeton \(%3,3\)<\/dt>/);
    // No gift on any package: no band, no ribbon, no total.
    for (const code of ['1000', '2500', '7500', '100000']) await updatePack(code, { bonusCoins: 0 });
    home = (await page('/store')).text;
    assert.doesNotMatch(home, /gift-band|class="gift"|Toplam <b>/);
    assert.doesNotMatch((await page('/store/package/1000', cookie)).text, /line-gift|Hediye jeton/);
    for (const code of ['1000', '2500', '7500', '100000']) await updatePack(code, { bonusCoins: Number(code) / 20 });
    assert.match((await page('/store')).text, /Kartla alımlarda %5 hediye jeton/);
  });

  test('sipariş, makbuz ve siparişlerim: hediye satırı ve toplam jeton', async () => {
    const o = await order(h, cookie, await pkg(h, '1000'), ada);
    await settle(h, cookie, o.paymentId, 'paid');
    assert.equal((await orderNow(h, cookie, o.order.no)).status, 'credited');
    const op = (await page(`/store/order/${o.order.no}`, cookie)).text;
    assert.match(op, /1\.050 jeton hesabına yüklendi/);
    assert.match(op, /<div class="line-gift"><dt>Hediye jeton \(%5\)<\/dt><dd>\+50 jeton<\/dd><\/div>/);
    assert.match(op, /<dt>Toplam jeton<\/dt><dd>1\.050 jeton<\/dd>/);
    const r = (await page(`/store/receipt/${o.order.no}`, cookie)).text;
    assert.match(r, /<dl class="slip-lines">[\s\S]*<div class="line-gift"><dt>Hediye jeton \(%5\)<\/dt><dd>\+50 jeton<\/dd><\/div>/);
    assert.match(r, /<dt>Toplam jeton<\/dt><dd>1\.050 jeton<\/dd>/);
    assert.match((await page(`/store/receipt/${o.order.no}?lang=en`, cookie)).text, /Gift coins \(5%\)<\/dt><dd>\+50 coins/);
    assert.match((await page('/store/history', cookie)).text, /<span class="order-gift">\+50 hediye<\/span>/);
    // In the app: the wallet's history line and the top-up notice say "hediye jeton" too.
    const id = (await h.sql.query('SELECT id FROM store_orders WHERE order_no = $1', [o.order.no])).rows[0].id;
    const led = await h.sql.query(`SELECT reason FROM ledger WHERE ref = $1 AND currency = 'coin'`, [`web:${id}`]);
    assert.deepEqual(led.rows.map((x) => x.reason), ['Jeton satın alma (+50 hediye jeton)']);
    let note;
    for (let i = 0; i < 50 && !note; i++) {
      note = (await h.sql.query(`SELECT body FROM team_notices WHERE category = 'topup' AND ref = $1`, [`topup:web:${id}`])).rows[0];
      if (!note) await new Promise((r) => setTimeout(r, 100));
    }
    assert.match(note?.body ?? '', /Kredi kartıyla aldığın 1\.000 jeton hesabına yüklendi\.\nHediye: \+50 hediye jeton\./);
    assert.doesNotMatch(note.body, /ek jeton/);
  });

  test('Daha fazla satın al: ana sayfa kartında panelin yüzdesi ve hesaplayıcı, ?coins= ile dolu sayfa', async () => {
    await setStore(h, admin, { custom: { bonusPercent: 7 } });
    const home = (await page('/store')).text;
    assert.match(home, /<section class="more-card"[\s\S]*?%7 hediye/);
    assert.match(home, /<form class="more-quick" method="get" action="\/store\/custom" novalidate>/);
    assert.match(home, /<input name="coins" inputmode="numeric"/);
    assert.equal(dataOf(home).custom.bonusPercent, 7);
    for (const k of ['price', 'bonus', 'total']) assert.match(home, new RegExp(`data-more="${k}">—<`));

    const filled = (await page('/store/custom?coins=150000', cookie)).text;
    assert.match(filled, /<p class="pk-gift"><span class="gift gift-l">[\s\S]*?%7 hediye jeton/);
    assert.match(filled, /name="moreCoins"[^>]*value="150\.000"/);
    assert.match(filled, /name="moreTl"[^>]*value="37\.950,00"/);
    assert.match(filled, /<div class="line-gift" data-more-row="bonus"><dt>Hediye jeton \(%7\)<\/dt><dd data-more="bonus">\+10\.500<\/dd>/);
    assert.match(filled, /data-more="total">160\.500 jeton</);
    assert.match(filled, /data-more="price">37\.950,00 TL</);
    // The buy form is still priced by the page's script (and again by the server), not by the address.
    assert.match(filled, /data-valid="0"/);

    // Too few, not a number, or markup: the count (digits only) is filled in, nothing is priced.
    const few = (await page('/store/custom?coins=5000', cookie)).text;
    assert.match(few, /name="moreCoins"[^>]*value="5\.000"/);
    assert.match(few, /data-more-row="bonus" hidden/);
    assert.match(few, /data-more="price">—</);
    const odd = (await page(`/store/custom?coins=${encodeURIComponent('"><script>alert(1)</script>')}`, cookie)).text;
    assert.match(odd, /name="moreCoins"[^>]*value="1"/);
    assert.doesNotMatch(odd, /<script>alert/);
    assert.doesNotMatch((await page('/store/custom?coins=abc', cookie)).text, /name="moreCoins"[^>]*value=/);

    // Bought: the order and the receipt say "Jeton", not "Paket", with the 7% gift.
    const quote = customQuote({ ...DEFAULT_SETTINGS.custom, bonusPercent: 7 }, 100_000_000, { coins: 150_000 });
    const [st, j] = await storeCall(
      h,
      'POST',
      '/api/store/orders',
      { package: 'custom', coins: 150_000, priceKurus: quote.priceKurus, bonusCoins: quote.bonusCoins, currency: 'TRY', idem: crypto.randomBytes(12).toString('hex'), publicNo: ada.no, consent: { terms: true, instant: true, version: TERMS }, lang: 'tr' },
      cookie,
    );
    assert.equal(st, 200, j.error);
    await settle(h, cookie, j.checkoutUrl.split('/').pop(), 'paid');
    assert.equal((await orderNow(h, cookie, j.order.no)).status, 'credited');
    const r = (await page(`/store/receipt/${j.order.no}`, cookie)).text;
    assert.match(r, /<div><dt>Jeton<\/dt><dd>150\.000 jeton<\/dd><\/div>/);
    assert.match(r, /Hediye jeton \(%7\)<\/dt><dd>\+10\.500 jeton/);
    assert.match(r, /<dt>Toplam jeton<\/dt><dd>160\.500 jeton<\/dd>/);
  });
});
