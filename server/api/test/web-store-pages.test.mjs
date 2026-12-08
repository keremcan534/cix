// Web mağazası's pages (web-store-pages.mjs): what a browser gets. Security headers and a strict Content-Security-Policy
// (no inline script or style anywhere), escaping of everything staff or a person typed, the language, the package
// links WhatsApp previews (Open Graph), the files, sign-in redirects that never leave the store, nobody else's order,
// the mock's page without a card field, and a closed store that shows no buy form.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { startApi } from './harness.mjs';
import { SECRET, buyer, login, order, settle, setStore, staffOf } from './web-store-kit.mjs';
import { LEGAL_ORDER } from '../web-store-legal.mjs';

const h = startApi({ STORE_MOCK_SECRET: SECRET, STORE_RECONCILE_MS: '0', STORE_SETTINGS_CACHE_MS: '0', RATE_STORE_ORDERS: '1000', RATE_STORE_LOGIN: '1000' });

/** { status, headers, text } of a page, as a browser would ask (no redirect followed). */
async function page(path, { cookie = '', lang = '', method = 'GET', headers = {} } = {}) {
  const r = await fetch(h.base + path, { method, redirect: 'manual', headers: { ...(cookie && { cookie }), ...(lang && { 'accept-language': lang }), ...headers } });
  return { status: r.status, headers: r.headers, text: await r.text() };
}

/** A request with the path sent as written (fetch would clean up ../ first). */
function raw(path) {
  return new Promise((resolve, reject) => {
    const u = new URL(h.base);
    const req = http.request({ host: u.hostname, port: u.port, path, method: 'GET' }, (res) => {
      let body = '';
      res.on('data', (d) => (body += d));
      res.on('end', () => resolve({ status: res.statusCode, text: body }));
    });
    req.on('error', reject);
    req.end();
  });
}

/** The page has no inline script, no inline style and no event handler attribute (the CSP would block them anyway). */
function strictHtml(text, where) {
  for (const m of text.matchAll(/<script\b[^>]*>/gi)) assert.ok(/\bsrc="\/store\/assets\//.test(m[0]) || /type="application\/json"/.test(m[0]), `${where}: satır içi betik ${m[0]}`);
  assert.doesNotMatch(text, /<style\b/i, `${where}: <style>`);
  // Attributes of real tags (text a person typed is escaped, so "onerror=" in it is only text).
  for (const [tag] of text.matchAll(/<[a-z][^<>]*>/gi)) {
    assert.doesNotMatch(tag, /\sstyle\s*=/i, `${where}: style= ${tag}`);
    assert.doesNotMatch(tag, /\son[a-z]+\s*=/i, `${where}: on…= olay ${tag}`);
    assert.doesNotMatch(tag, /=\s*"?\s*javascript:/i, `${where}: javascript: ${tag}`);
  }
}

let admin;
let ada;
let cookie;

describe('Web mağazası sayfaları', () => {
  test('güvenlik başlıkları: sıkı CSP, çerçeveye girmez, önbelleğe alınmaz', async () => {
    const r = await page('/store');
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'text/html; charset=utf-8');
    const csp = r.headers.get('content-security-policy');
    for (const part of ["default-src 'none'", "script-src 'self'", "style-src 'self'", "frame-ancestors 'none'", "form-action 'self'", "base-uri 'none'", "connect-src 'self'"]) assert.ok(csp.includes(part), part);
    assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval|\*/);
    assert.equal(r.headers.get('x-frame-options'), 'DENY');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('referrer-policy'), 'same-origin');
    assert.equal(r.headers.get('cross-origin-opener-policy'), 'same-origin');
    assert.match(r.headers.get('permissions-policy'), /payment=\(\)/);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    strictHtml(r.text, '/store');
    // The test server says so on every page.
    assert.match(r.text, /class="test-strip"/);
    // HEAD: the same headers, no body.
    const hd = await page('/store', { method: 'HEAD' });
    assert.equal(hd.status, 200);
    assert.equal(hd.text, '');
  });

  test('dil: tarayıcının dili, ?lang ile seçilen (çerezde kalır), varsayılan Türkçe', async () => {
    assert.match((await page('/store')).text, /<html lang="tr">/);
    assert.match((await page('/store', { lang: 'en-GB,en;q=0.9' })).text, /<html lang="en">/);
    assert.match((await page('/store', { lang: 'de-DE,de' })).text, /<html lang="tr">/);
    const pick = await page('/store?lang=en');
    assert.match(pick.text, /<html lang="en">/);
    assert.match(pick.headers.get('set-cookie'), /^sc_lang=en; Path=\/store; Max-Age=31536000; SameSite=Lax/);
    assert.match((await page('/store', { cookie: 'sc_lang=en', lang: 'tr' })).text, /<html lang="en">/);
    // Anything else is ignored.
    const odd = await page('/store?lang=<x>');
    assert.match(odd.text, /<html lang="tr">/);
    assert.equal(odd.headers.get('set-cookie'), null);
  });

  test('ana sayfa: satıştaki paketler, kapalı mağaza uyarısı; satışta olmayan paket bulunamaz', async () => {
    const r = await page('/store');
    const links = [...r.text.matchAll(/href="\/store\/package\/([a-z0-9-]+)"/g)].map((m) => m[1]);
    assert.deepEqual([...new Set(links)], ['500', '1000', '2500', '5000', '10000']);
    // Closed until staff open it.
    assert.match(r.text, /class="notice" role="status"/);
    for (const p of ['/store/package/25000', '/store/package/500000', '/store/package/yok', '/store/package/%3Cscript%3E', `/store/package/${'a'.repeat(40)}`]) {
      const x = await page(p);
      assert.equal(x.status, 404, p);
      assert.match(x.headers.get('content-security-policy'), /default-src 'none'/);
      assert.doesNotMatch(x.text, /<script>/);
      assert.match(x.text, /<meta name="robots" content="noindex, nofollow">/);
    }
    assert.equal((await page('/store/nerede')).status, 404);
    assert.equal((await page('/store/legal/yok')).status, 404);
  });

  test('paket bağlantısı WhatsApp önizlemesi verir: başlık, fiyat, görsel; görsel herkese açık', async () => {
    const r = await page('/store/package/2500');
    assert.equal(r.status, 200);
    const og = Object.fromEntries([...r.text.matchAll(/<meta property="og:([a-z:_]+)" content="([^"]*)">/g)].map((m) => [m[1], m[2]]));
    assert.equal(og.title, '2.500 jeton, 500,00 TL');
    assert.equal(og.url, `${h.base}/store/package/2500`);
    assert.match(og.image, new RegExp(`^${h.base}/store/og/tier-\\d\\.jpg$`));
    assert.deepEqual([og['image:width'], og['image:height'], og.locale], ['1200', '630', 'tr_TR']);
    assert.match(r.text, /<meta name="twitter:card" content="summary_large_image">/);
    assert.match(r.text, new RegExp(`<link rel="canonical" href="${h.base}/store/package/2500">`));
    assert.doesNotMatch(r.text, /name="robots"/);
    strictHtml(r.text, '/store/package/2500');
    // Signed out: a sign-in link that comes back here, no buy form.
    assert.match(r.text, /href="\/store\/login\?next=%2Fstore%2Fpackage%2F2500"/);
    assert.doesNotMatch(r.text, /<form class="buy"/);
    const img = await fetch(og.image);
    assert.equal(img.status, 200);
    assert.equal(img.headers.get('content-type'), 'image/jpeg');
    // WhatsApp's and other apps' preview fetchers load it from their own servers.
    assert.equal(img.headers.get('cross-origin-resource-policy'), 'cross-origin');
    const bytes = Buffer.from(await img.arrayBuffer());
    assert.deepEqual([...bytes.subarray(0, 3)], [0xff, 0xd8, 0xff]);
    assert.ok(bytes.length < 300_000, `önizleme ${bytes.length} bayt`);
    // English link: English text.
    const en = await page('/store/package/2500?lang=en');
    assert.match(en.text, /<meta property="og:title" content="2,500 coins, ₺500.00">/);
    // An unknown image name falls back to the store's own picture, never a file path.
    assert.equal((await fetch(`${h.base}/store/og/..%2F..%2Fpackage.json`)).headers.get('content-type'), 'image/jpeg');
  });

  test('dosyalar: sürümlü adres kalıcı önbellek, ETag, yol dışına çıkılamaz', async () => {
    const home = (await page('/store')).text;
    const css = /href="(\/store\/assets\/store\.css\?v=[0-9a-f]+)"/.exec(home)[1];
    const r = await fetch(h.base + css);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'text/css; charset=utf-8');
    assert.equal(r.headers.get('cache-control'), 'public, max-age=31536000, immutable');
    assert.equal(r.headers.get('cross-origin-resource-policy'), 'same-origin');
    const etag = r.headers.get('etag');
    assert.equal((await fetch(h.base + css, { headers: { 'if-none-match': etag } })).status, 304);
    // Without the version (or an old one): an hour.
    assert.equal((await fetch(`${h.base}/store/assets/store.css`)).headers.get('cache-control'), 'public, max-age=3600');
    assert.equal((await fetch(`${h.base}/store/assets/store.js?v=eski`)).headers.get('cache-control'), 'public, max-age=3600');
    for (const p of ['/store/assets/../../index.mjs', '/store/assets/..%2F..%2Findex.mjs', '/store/assets/%2e%2e/%2e%2e/package.json', '/store/assets/fonts/../../web-store.mjs', '/store/assets/', '/store/og/../../index.mjs']) {
      const x = await raw(p);
      assert.notEqual(x.status, 200, p);
      assert.doesNotMatch(x.text, /import |"dependencies"/, p);
    }
  });

  test('giriş gerektiren sayfalar girişe yollar; giriş sonrası dönüş yalnız mağazanın içine', async () => {
    for (const p of ['/store/history', '/store/order/SC-0123456789', '/store/receipt/SC-0123456789', '/store/mock-checkout/mpay_x']) {
      const r = await page(p);
      assert.equal(r.status, 303, p);
      assert.equal(r.headers.get('location'), `/store/login?next=${encodeURIComponent(p)}`);
    }
    const nextOf = async (n) => /data-next="([^"]*)"/.exec((await page(`/store/login?next=${encodeURIComponent(n)}`)).text)[1];
    assert.equal(await nextOf('/store/package/500'), '/store/package/500');
    for (const evil of ['https://evil.example', '//evil.example', '/store//evil.example', '/store/../api/me', 'javascript:alert(1)', '/storeX', '/api/store/me', '/store/package/500?x=<y>'])
      assert.equal(await nextOf(evil), '/store', evil);
    const login = await page('/store/login');
    assert.match(login.text, /<meta name="robots" content="noindex, nofollow">/);
    strictHtml(login.text, '/store/login');
  });

  test('personelin ve kişinin yazdığı her şey kaçışlanır (şirket adı, hesap adı)', async () => {
    admin = await staffOf(h);
    await setStore(h, admin, { company: { name: '<script>alert(1)</script> & Ortak "A.Ş."', address: "Adres'<img src=x onerror=alert(2)>" } });
    ada = await buyer(h, '<img src=x onerror=alert(3)> Ada');
    cookie = await login(h, ada);
    for (const p of ['/store', '/store/history', '/store/legal/iletisim', '/store/package/500']) {
      const r = await page(p, { cookie });
      assert.equal(r.status, 200, p);
      assert.doesNotMatch(r.text, /<script>alert|<img src=x/, p);
      strictHtml(r.text, p);
    }
    const home = (await page('/store', { cookie })).text;
    assert.ok(home.includes('&lt;script&gt;alert(1)&lt;/script&gt; &amp; Ortak &quot;A.Ş.&quot;'));
    assert.ok(home.includes('&lt;img src=x onerror=alert(3)&gt; Ada'));
    // The page's data (read by store.js) can't close its own <script>.
    const data = /<script type="application\/json" id="sc-data">([\s\S]*?)<\/script>/.exec(home)[1];
    assert.doesNotMatch(data, /</);
    assert.equal(JSON.parse(data).lang, 'tr');
  });

  test('kapalı mağazada giriş yapan da satın alma formu görmez; açılınca görür', async () => {
    assert.doesNotMatch((await page('/store/package/500', { cookie })).text, /<form class="buy"/);
    await setStore(h, admin, { enabled: true, risk: { holdScore: 500, blockScore: 600 } });
    const r = await page('/store/package/500', { cookie });
    assert.match(r.text, /<form class="buy" novalidate data-package="500" data-price="10000" data-currency="TRY" data-coins="500" data-bonus="0" data-no="\d{12}" data-terms="2026-12-08">/);
    assert.match(r.text, /name="terms" required/);
    assert.match(r.text, /name="instant" required/);
    // No birth date: told to add it in the app, no form.
    const young = await buyer(h, 'Doğum Yok');
    await h.sql.query('UPDATE users SET birth_date = NULL WHERE id = $1', [young.user.id]);
    const yc = await login(h, young);
    assert.doesNotMatch((await page('/store/package/500', { cookie: yc })).text, /<form class="buy"/);
  });

  test('sipariş sayfası: yalnız sahibine; makbuz yalnız yüklenince; ödeme sayfasında kart alanı yok', async () => {
    const o = await order(h, cookie, { code: '500', priceKurus: 10_000, currency: 'TRY', coins: 500, bonusCoins: 0 }, ada);
    const mine = await page(`/store/order/${o.order.no}`, { cookie });
    assert.equal(mine.status, 200);
    assert.ok(mine.text.includes(o.order.no));
    assert.match(mine.text, /<meta name="robots" content="noindex, nofollow">/);
    strictHtml(mine.text, 'sipariş');
    // Not paid yet: the receipt sends back to the order.
    const rc = await page(`/store/receipt/${o.order.no}`, { cookie });
    assert.deepEqual([rc.status, rc.headers.get('location')], [303, `/store/order/${o.order.no}`]);
    // The mock's "payment page": buttons only. No card number, expiry, CVC or anything a card would go in.
    const mock = await page(`/store/mock-checkout/${o.paymentId}`, { cookie });
    assert.equal(mock.status, 200);
    assert.match(mock.text, /data-outcome="paid"/);
    assert.doesNotMatch(mock.text, /cc-number|cc-exp|cc-csc|card-?number|cvv|cvc|type="password"|name="pan"/i);
    assert.equal([...mock.text.matchAll(/<input\b/g)].length, 1, 'yalnız "eksik tutar" kutusu');
    strictHtml(mock.text, 'mock');
    // Someone else: neither the order, the receipt nor the payment page.
    const eve = await buyer(h, 'Başkası');
    const ec = await login(h, eve);
    for (const p of [`/store/order/${o.order.no}`, `/store/receipt/${o.order.no}`, `/store/mock-checkout/${o.paymentId}`]) {
      const r = await page(p, { cookie: ec });
      assert.equal(r.status, 404, p);
      assert.ok(!r.text.includes(String(o.paymentId)) || p.includes('mock-checkout'), p);
    }
    assert.equal((await page('/store/order/SC-0123', { cookie })).status, 404);
    // Paid: the receipt shows the transaction and the ledger row.
    await settle(h, cookie, o.paymentId, 'paid');
    const rec = await page(`/store/receipt/${o.order.no}`, { cookie });
    assert.equal(rec.status, 200);
    assert.ok(rec.text.includes(o.paymentId));
    strictHtml(rec.text, 'makbuz');
    const hist = await page('/store/history', { cookie });
    assert.ok(hist.text.includes(`/store/order/${o.order.no}`));
  });

  test('yasal sayfalar: hepsi açılır, avukat onayına kadar taslak olduğunu söyler', async () => {
    for (const k of LEGAL_ORDER) {
      for (const lang of ['tr', 'en']) {
        const r = await page(`/store/legal/${k}?lang=${lang}`);
        assert.equal(r.status, 200, `${k} ${lang}`);
        assert.match(r.text, /<p class="notice">/, `${k} ${lang} taslak uyarısı`);
        strictHtml(r.text, k);
      }
    }
    await setStore(h, admin, { legal: { approved: true } });
    assert.doesNotMatch((await page(`/store/legal/${LEGAL_ORDER[0]}`)).text, /<p class="notice">/);
  });
});
