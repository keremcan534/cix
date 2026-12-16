// Web mağazası at the website's address (STORE_PUBLIC_URL=https://…/magaza, docs/WEB_MAGAZA.md › Adres): the
// website's proxy passes /magaza/… on to this server as it is. Pages under /magaza link within /magaza, their buttons
// call /magaza/api/… (the store's /api/store/…), the session cookie is only for /magaza, the way back from the payment
// page is the public address, and the website's own address passes the store's origin check. The old /store pages go
// there (302, no-store); their files and the order pages a payment started there come back to stay; a provider's
// webhook never goes through the proxy.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { startApi } from './harness.mjs';
import { SECRET, buyer, codeOf, orderBody, setStore, staffOf } from './web-store-kit.mjs';

const SITE = 'https://site.example.com';
const HOME = `${SITE}/magaza`;
// Written with a slash at the end, as a person might: the address is the same.
const h = startApi({ STORE_PUBLIC_URL: `${HOME}/`, STORE_MOCK_SECRET: SECRET, STORE_RECONCILE_MS: '0', STORE_SETTINGS_CACHE_MS: '0', RATE_STORE_ORDERS: '1000', RATE_STORE_LOGIN: '1000' });

/** { status, location, cache, cookie, text } of a request, no redirect followed. */
async function get(path, { cookie = '', headers = {}, method = 'GET', body } = {}) {
  const r = await fetch(h.base + path, { method, redirect: 'manual', headers: { ...(cookie && { cookie }), ...headers }, body });
  return { status: r.status, location: r.headers.get('location') ?? '', cache: r.headers.get('cache-control') ?? '', cookie: r.headers.get('set-cookie') ?? '', text: await r.text() };
}

/** A call of a /magaza page's button, as the proxy passes it on: the website's origin, the store's header. */
async function call(method, path, body, cookie = '', origin = SITE) {
  const r = await get(path, { method, cookie, body: body === undefined ? undefined : JSON.stringify(body), headers: { 'content-type': 'application/json', 'x-store-request': '1', origin } });
  let json = null;
  try {
    json = JSON.parse(r.text);
  } catch {
    json = {};
  }
  return { ...r, json };
}

const dataOf = (text) => JSON.parse(/<script type="application\/json" id="sc-data">([^<]*)<\/script>/.exec(text)[1]);
const ogOf = (text) => Object.fromEntries([...text.matchAll(/<meta property="og:([a-z:_]+)" content="([^"]*)">/g)].map((m) => [m[1], m[2]]));

let ada;
let cookie;

describe('Web mağazası sitenin adresinde (/magaza)', () => {
  test('eski /store sayfası /magaza’ya gider, yolu ve sorgusuyla; tarayıcı bunu hatırlamaz', async () => {
    for (const path of ['/store', '/store/', '/store/package/2500?lang=en', '/store/login?next=%2Fstore%2Fhistory', '/store/legal/iade', '/store/history']) {
      const r = await get(path);
      assert.equal(r.status, 302, path);
      assert.equal(r.location, `${HOME}${path.slice('/store'.length) || '/'}`, path);
      assert.equal(r.cache, 'no-store', path);
    }
  });

  test('/magaza sayfaları açılır; bağlantıları, dosyaları ve çağrıları /magaza altında', async () => {
    for (const path of ['/magaza', '/magaza/']) assert.equal((await get(path)).status, 200, path);
    const r = await get('/magaza');
    assert.match(r.text, /href="\/magaza\/package\/2500"/);
    assert.match(r.text, /<script src="\/magaza\/assets\/store\.js\?v=[0-9a-f]{10}" defer><\/script>/);
    assert.match(r.text, /<link rel="stylesheet" href="\/magaza\/assets\/store\.css\?v=/);
    assert.match(r.text, /href="\/magaza\/legal\/kosullar"/);
    // Nothing on the page leads back to /store.
    assert.doesNotMatch(r.text, /["'(]\/store[/"?]/);
    const data = dataOf(r.text);
    assert.deepEqual([data.root, data.api], ['/magaza', '/magaza/api']);
    assert.equal(ogOf(r.text).url, `${HOME}/`);
    for (const path of ['/magaza/assets/store.css', '/magaza/assets/store.js', '/magaza/og/tier-1.jpg']) assert.equal((await get(path)).status, 200, path);
    // The language cookie is the store's path's alone.
    assert.match((await get('/magaza?lang=en')).cookie, /^sc_lang=en; Path=\/magaza;/);
    assert.equal((await get('/magaza/nerede')).status, 404);
  });

  test('paket bağlantısı ve önizlemesi sitenin adresinde', async () => {
    const r = await get('/magaza/package/2500');
    assert.equal(r.status, 200);
    const og = ogOf(r.text);
    assert.equal(og.url, `${HOME}/package/2500`);
    assert.match(og.image, new RegExp(`^${HOME}/og/tier-\\d\\.jpg$`));
    assert.match(r.text, new RegExp(`<link rel="canonical" href="${HOME}/package/2500">`));
    assert.match(r.text, /href="\/magaza\/login\?next=%2Fmagaza%2Fpackage%2F2500"/);
  });

  test('eski adresin dosyaları ve sipariş sayfaları yerinde kalır; girişten sonra /magaza’da açılır', async () => {
    assert.equal((await get('/store/assets/store.css')).status, 200);
    assert.equal((await get('/store/og/tier-1.jpg')).status, 200);
    for (const path of ['/store/order/SC-ABC1234567', '/store/receipt/SC-ABC1234567']) {
      const r = await get(path);
      assert.equal(r.status, 303, path);
      assert.equal(r.location, `/store/login?next=${encodeURIComponent(path)}`, path);
    }
    // That sign-in page moves to /magaza, and an old /store page to go back to becomes the same page under /magaza.
    assert.equal((await get('/store/login?next=%2Fstore%2Forder%2FSC-ABC1234567')).location, `${HOME}/login?next=%2Fstore%2Forder%2FSC-ABC1234567`);
    assert.match((await get('/magaza/login?next=%2Fstore%2Forder%2FSC-ABC1234567')).text, /data-next="\/magaza\/order\/SC-ABC1234567"/);
    // Never another site, nor a page outside the store.
    for (const next of ['https%3A%2F%2Fevil.example', '%2F%2Fevil.example', '%2Fapi%2Fstore%2Fme', '%2Fmagaza%2F..%2Fapi']) assert.match((await get(`/magaza/login?next=${next}`)).text, /data-next="\/magaza"/, next);
  });

  test('giriş /magaza/api üzerinden; oturum çerezi yalnız /magaza için', async () => {
    ada = await buyer(h, 'Ada Magaza');
    const s = await call('POST', '/magaza/api/login/start', { publicNo: ada.no });
    assert.equal(s.status, 200, s.json.error);
    const v = await call('POST', '/magaza/api/login/verify', { challenge: s.json.challenge, code: await codeOf(h, ada.user.id) });
    assert.equal(v.status, 200, v.json.error);
    assert.match(v.cookie, /^sc_store=[A-Za-z0-9_-]{20,}; Path=\/magaza; HttpOnly; SameSite=Lax; Max-Age=\d+; Secure$/);
    cookie = `sc_store=${/sc_store=([^;]+)/.exec(v.cookie)[1]}`;
    const me = await call('GET', '/magaza/api/me', undefined, cookie);
    assert.equal(me.status, 200, me.json.error);
    assert.equal(me.json.account.publicNo, ada.no);
    assert.match((await get('/magaza', { cookie })).text, /href="\/magaza\/history"/);
    // Signing out clears the same cookie.
    const out = await call('POST', '/magaza/api/logout', {}, cookie);
    assert.equal(out.status, 200);
    assert.match(out.cookie, /^sc_store=; Path=\/magaza; .*Max-Age=0/);
  });

  test('başka bir siteden gelen çağrı reddedilir; sağlayıcı bildirimi /magaza’dan geçmez', async () => {
    const r = await call('POST', '/magaza/api/login/start', { publicNo: ada.no }, '', 'https://evil.example');
    assert.equal(r.status, 403);
    assert.equal(r.json.code, 'bad_origin');
    const hook = await get('/magaza/api/webhook/mock', { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } });
    assert.equal(hook.status, 404);
    // The API's other routes aren't under /magaza.
    assert.equal((await call('GET', '/magaza/api/config')).status, 404);
  });

  test('/magaza’dan verilen sipariş: ödeme sayfası ve dönüş /magaza’da; eski sayfadan verilen eski adreste', async () => {
    const admin = await staffOf(h);
    await setStore(h, admin, { enabled: true, risk: { holdScore: 500, blockScore: 600 } });
    const s = await call('POST', '/magaza/api/login/start', { publicNo: ada.no });
    const v = await call('POST', '/magaza/api/login/verify', { challenge: s.json.challenge, code: await codeOf(h, ada.user.id) });
    cookie = `sc_store=${/sc_store=([^;]+)/.exec(v.cookie)[1]}`;
    const p = { code: '500', priceKurus: 10_000, currency: 'TRY', coins: 500, bonusCoins: 0 };
    const o = await call('POST', '/magaza/api/orders', orderBody(p, ada), cookie);
    assert.equal(o.status, 200, o.json.error);
    assert.match(o.json.checkoutUrl, new RegExp(`^${HOME}/mock-checkout/mpay_[A-Za-z0-9_-]+$`));
    const id = o.json.checkoutUrl.split('/').pop();
    const mock = await get(`/magaza/mock-checkout/${id}`, { cookie });
    assert.equal(mock.status, 200);
    assert.match(mock.text, new RegExp(`data-return="/magaza/order/${o.json.order.no}"`));
    const settled = await call('POST', '/magaza/api/mock/settle', { id, outcome: 'paid' }, cookie);
    assert.equal(settled.status, 200, settled.json.error);
    const back = await get(`/magaza/order/${o.json.order.no}`, { cookie });
    assert.equal(back.status, 200);
    assert.match(back.text, new RegExp(`href="/magaza/receipt/${o.json.order.no}"`));
    assert.equal((await get(`/magaza/receipt/${o.json.order.no}`, { cookie })).status, 200);
    // A /store page still open from before the move orders through /api/store: it comes back to /store, where it signed in.
    const old = await get('/api/store/orders', { method: 'POST', cookie, body: JSON.stringify(orderBody(p, ada)), headers: { 'content-type': 'application/json', 'x-store-request': '1' } });
    assert.equal(old.status, 200, old.text);
    assert.match(JSON.parse(old.text).checkoutUrl, new RegExp(`^${h.base}/store/mock-checkout/mpay_`));
  });

  test('uygulamanın kart bağlantısı /magaza’da açılır; oturum çerezi /magaza için, eski /store/app bileti yemeden gider', async () => {
    const admin = await staffOf(h);
    await setStore(h, admin, { enabled: true, appLinks: true });
    const [st, j] = await h.call('POST', '/api/wallet/card-store/link', { platform: 'android', extToken: 'play-billing-choice-token.0123456789_abcdef' }, ada.session);
    assert.equal(st, 200, j.error);
    assert.match(j.url, new RegExp(`^${HOME}/app\\?t=[A-Za-z0-9_-]{43}$`));
    const ticket = j.url.split('t=')[1];
    // The address the app had before the move goes on to /magaza with the ticket, unused.
    const moved = await get(`/store/app?t=${ticket}`);
    assert.deepEqual([moved.status, moved.location], [302, `${HOME}/app?t=${ticket}`]);
    assert.deepEqual((await get(`/magaza/app?t=${ticket}`, { method: 'HEAD' })).location, '/magaza/login');
    const r = await get(`/magaza/app?t=${ticket}`);
    assert.deepEqual([r.status, r.location, r.cache], [303, '/magaza', 'no-store']);
    assert.match(r.cookie, /^sc_store=[A-Za-z0-9_-]{20,}; Path=\/magaza; HttpOnly; SameSite=Lax; Max-Age=\d+; Secure$/);
    const c = `sc_store=${/sc_store=([^;]+)/.exec(r.cookie)[1]}`;
    assert.equal((await call('GET', '/magaza/api/me', undefined, c)).json.account.publicNo, ada.no);
    // Once only.
    assert.deepEqual([(await get(`/magaza/app?t=${ticket}`)).location], ['/magaza/login']);
  });

  test('vekil sunucu güvenilmezse adresi bir kez günlüğe yazılır', async () => {
    const from = h.logs.length;
    await get('/magaza', { headers: { 'x-store-proxy': '1', 'x-forwarded-for': '203.0.113.7' } });
    assert.match(await h.waitLog(/store proxy: requests come from 203\.0\.113\.7 /, from), /trusted_proxies/);
  });
});
