// Jeton Yükle's "Kredi kartı" tab (web-store-app.mjs): off until staff turn the store setting appLinks on; then the
// Android app reads the packages, opens an order with Google Play's billing choice token and pays it in its own window;
// apps before the tab are told it is off (they would open the browser). The older one-time link still works: the app gets a link with Google Play's billing choice token, the link signs the browser in once,
// the orders of that session carry the token and are reported to Google (web-store-google.mjs) with their refunds; and
// every top-up rings once with the cash sound (topup-notice.mjs).
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';

import { startApi } from './harness.mjs';
import { SECRET, buyer, coinsOf, login, order, pkg, setStore, settle, staffOf, storeCall, until } from './web-store-kit.mjs';

// Google's Play Developer API, as the server reaches it: a token, and the external transactions it reports.
const google = { reports: [], refunds: [], fail: 0 };
const PKG = 'com.similarclub.app';
const server = http.createServer(async (req, res) => {
  let body = '';
  for await (const ch of req) body += ch;
  const url = new URL(req.url, 'http://x');
  const send = (status, j) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(j));
  if (url.pathname === '/token') return send(200, { access_token: 'gtok', expires_in: 3600 });
  if (req.headers.authorization !== 'Bearer gtok') return send(401, {});
  const base = `/androidpublisher/v3/applications/${PKG}/externalTransactions`;
  if (google.fail > 0) return (google.fail--, send(503, { error: { message: 'unavailable' } }));
  if (url.pathname === base) {
    const id = url.searchParams.get('externalTransactionId');
    if (google.reports.some((r) => r.id === id)) return send(409, { error: { status: 'ALREADY_EXISTS' } });
    google.reports.push({ id, body: JSON.parse(body) });
    return send(200, { externalTransactionId: id });
  }
  const m = new RegExp(`^${base}/([^/:]+):refund$`).exec(url.pathname);
  if (m) return (google.refunds.push({ id: decodeURIComponent(m[1]), body: JSON.parse(body) }), send(200, {}));
  return send(404, {});
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const G = `http://127.0.0.1:${server.address().port}`;
after(() => server.close());

const h = startApi({
  STORE_MOCK_SECRET: SECRET,
  STORE_RECONCILE_MS: '0',
  STORE_SETTINGS_CACHE_MS: '0',
  RATE_STORE_ORDERS: '1000',
  RATE_STORE_LOGIN: '1000',
  RATE_CARD_STORE_LINKS: '1000',
  POPULAR_PACKS_CACHE_MS: '0',
  GOOGLE_SERVICE_ACCOUNT: JSON.stringify({ client_email: 'play@test.iam.gserviceaccount.com', private_key: crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }) }),
  GOOGLE_API_URL: G,
  GOOGLE_TOKEN_URL: `${G}/token`,
  GOOGLE_VOIDED_POLL_MIN: '0',
  VIP_RECHECK_MIN: '0',
});
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const TOKEN = 'play-billing-choice-token.0123456789_abcdef';

/** The app's link (POST /api/wallet/card-store/link) for `who`. */
const linkFor = (who, body = { platform: 'android', extToken: TOKEN }) => h.call('POST', '/api/wallet/card-store/link', body, who.session);
/** Opens the link as the browser does (no redirect followed): [status, Location, Set-Cookie]. */
async function open(link, { method = 'GET', cookie = '' } = {}) {
  const r = await fetch(link.replace(/^https?:\/\/[^/]+/, h.base), { method, redirect: 'manual', headers: cookie ? { cookie } : {} });
  return [r.status, r.headers.get('location'), r.headers.get('set-cookie') ?? '', r.headers.get('referrer-policy')];
}

let admin;
let ada;

describe('Uygulamada kredi kartı seçeneği', () => {
  test('kapalı başlar: uygulama görmez, bağlantı istenemez', async () => {
    admin = await staffOf(h);
    ada = await buyer(h, 'Ada Kart');
    assert.deepEqual((await h.call('GET', '/api/wallet/card-store', null, ada.session))[1], { on: false });
    const [st, j] = await linkFor(ada);
    assert.deepEqual([st, j.code], [403, 'card_store_off']);
    // The panel's switch alone isn't enough while the store doesn't sell.
    await setStore(h, admin, { appLinks: true });
    assert.deepEqual((await h.call('GET', '/api/wallet/card-store', null, ada.session))[1], { on: false });
    await setStore(h, admin, { enabled: true });
    // An app before the tab would send the person out to the browser: it is told the card is off.
    assert.deepEqual((await h.call('GET', '/api/wallet/card-store', null, ada.session))[1], { on: false });
    assert.equal((await h.call('GET', '/api/wallet/card-store?inApp=1', null, ada.session))[1].on, true);
    // Not without an app session.
    assert.equal((await h.call('GET', '/api/wallet/card-store', null, null))[0], 401);
  });

  /** The body the app's "Kartla öde" sends for package `p`. */
  const appOrder = (p, extra = {}) => ({ platform: 'android', extToken: TOKEN, package: p.code, coins: p.coins, bonusCoins: p.bonusCoins, priceKurus: p.priceKurus, currency: p.currency, accepted: true, legalVersion: '2026-12-08', idem: crypto.randomBytes(12).toString('hex'), lang: 'tr', ...extra });
  const buy = (who, body) => h.call('POST', '/api/wallet/card-store/order', body, who.session);

  test('uygulama içinde: paketler ve hediye kuralı mağazanınkiyle aynı', async () => {
    const [, tab] = await h.call('GET', '/api/wallet/card-store?inApp=1', null, ada.session);
    const [, cat] = await storeCall(h, 'GET', '/api/store/catalog');
    assert.deepEqual(tab.packages, cat.packages);
    assert.deepEqual(tab.custom, cat.custom);
    assert.equal(tab.legal.version, cat.legal.version);
    assert.match(tab.legal.saleUrl, /\/legal\/mesafeli-satis$/);
  });

  test('Popüler şeridi gerçek satıştan: Google Play, kart ve Coins Bank birlikte, son 30 günde en çok kişinin aldığı iki miktar', async () => {
    const people = [];
    for (const name of ['Bir', 'İki', 'Üç', 'Dört', 'Beş']) people.push(await buyer(h, `Popüler ${name}`));
    const some = (k) => people.slice(0, k);
    let n = 0;
    const sold = async (coins, who, x = {}) => {
      for (const p of who)
        await q('INSERT INTO purchases (user_id, platform, product_id, transaction_id, coins, status, sandbox) VALUES ($1, $2, $3, $4, $5, $6, $7)', [p.user.id, x.platform ?? 'android', `p_${coins}`, `populer${++n}`, coins, x.status ?? 'credited', x.sandbox ?? false]);
    };
    const bank = async (coins, who, kind = 'bank_sale', age = '0 days') => {
      const ids = [];
      for (const p of who) ids.push((await q('INSERT INTO coin_transfers (kind, from_user, to_user, coins, actor, ref, created_at) VALUES ($1, $2, $3, $4, $2, $5, now() - $6::interval) RETURNING id', [kind, admin.user.id, p.user.id, coins, `populer${++n}`, age]))[0].id);
      return ids;
    };
    const marked = async () => (await h.call('GET', '/api/catalog'))[1].packs.filter((p) => p.popular).map((p) => p.coins);
    const onCard = async () => (await h.call('GET', '/api/wallet/card-store?inApp=1', null, ada.session))[1].packages.filter((p) => p.popular).map((p) => p.coins);
    assert.deepEqual(await marked(), [], 'satış yokken şerit yok');
    // None of these makes a pack popular: refunds, sandbox, test, stock sold to a bank, one person's many buys, a sale taken back.
    await sold(15_000, some(5), { status: 'refunded' });
    await sold(20_000, some(5), { sandbox: true });
    await sold(30_000, some(5), { platform: 'test' });
    await bank(50_000, some(5), 'wholesale');
    await sold(7_500, [people[0], people[0], people[0], people[1]]);
    const back = await bank(50_000, some(3), 'admin_load');
    for (const id of back) await q("INSERT INTO coin_transfers (kind, from_user, to_user, coins, actor, ref, reverses) VALUES ('admin_reverse', $1, $1, 50000, $1, $2, $3)", [admin.user.id, `populer${++n}`, id]);
    // Older than 30 days.
    await bank(5_000, some(5), 'bank_sale', '30 days 1 minute');
    // An amount no shelf has.
    await bank(4_550, some(5));
    assert.deepEqual(await marked(), []);
    // The ways of buying add up: a third person at the Coins Bank makes it popular on both tabs.
    await sold(10_000, some(1));
    await sold(10_000, [people[1]], { platform: 'web' });
    assert.deepEqual(await marked(), []);
    await bank(10_000, [people[2]]);
    assert.deepEqual([await marked(), await onCard()], [[10_000], [10_000]]);
    await sold(1_000, some(5));
    await sold(2_500, some(4), { platform: 'ios' });
    await bank(5_000, some(4));
    await sold(7_500, [people[2]]);
    // Five that enough people bought: the two with the most people. 7.500 has the most sales at three people, and stays out.
    await sold(7_500, [people[0], people[0], people[0], people[0]]);
    assert.deepEqual((await marked()).sort((a, b) => a - b), [1_000, 2_500]);
    await bank(10_000, some(5), 'bank_sale', '29 days 23 hours');
    assert.deepEqual([(await marked()).sort((a, b) => a - b), (await onCard()).sort((a, b) => a - b)], [[1_000, 10_000], [1_000, 10_000]]);
    // Rolling 30 days, in the stores and at the Coins Bank alike: what is older falls out by itself.
    await q("UPDATE purchases SET created_at = now() - interval '30 days 1 minute' WHERE coins = 1000 AND transaction_id LIKE 'populer%'");
    assert.deepEqual((await marked()).sort((a, b) => a - b), [2_500, 10_000]);
    await q("UPDATE purchases SET created_at = now() - interval '29 days 23 hours' WHERE coins = 1000 AND transaction_id LIKE 'populer%'");
    assert.deepEqual((await marked()).sort((a, b) => a - b), [1_000, 10_000]);
  });

  test('uygulama içinde sipariş: yalnız Android, Google jetonu, onay ve gösterilen fiyatla', async () => {
    const p = await pkg(h, '1000');
    assert.equal((await buy(ada, appOrder(p, { platform: 'ios' })))[1].code, 'card_store_platform');
    assert.equal((await buy(ada, appOrder(p, { extToken: undefined })))[0], 400);
    assert.equal((await buy(ada, appOrder(p, { accepted: false })))[1].code, 'consent_required');
    assert.equal((await buy(ada, appOrder(p, { legalVersion: '2020-01-01' })))[1].code, 'terms_changed');
    assert.equal((await buy(ada, appOrder(p, { priceKurus: p.priceKurus - 1 })))[1].code, 'price_changed');
    assert.equal((await buy(ada, appOrder(p, { bonusCoins: p.bonusCoins + 1 })))[1].code, 'price_changed');
    assert.equal((await h.call('POST', '/api/wallet/card-store/order', appOrder(p), null))[0], 401);
    assert.equal((await q('SELECT count(*) AS n FROM store_orders WHERE user_id = $1', [ada.user.id]))[0].n, '0', 'ret hiçbir sipariş bırakmaz');
  });

  test('kendi imzaladığımız iPhone sürümü: Google jetonu istenmez, sipariş Google’a bildirilmez; öteki iPhone’lar kapalı', async () => {
    const p = await pkg(h, '1000');
    const ela = await buyer(h, 'Ela Kart');
    const iphone = (x = {}) => appOrder(p, { platform: 'ios', build: 'direct', extToken: undefined, ...x });
    for (const build of [undefined, 'appstore', '', 1, { a: 1 }]) assert.equal((await buy(ela, iphone({ build })))[1].code, 'card_store_platform', String(build));
    // `build` opens nothing on Android: Google's token is still asked for.
    assert.equal((await buy(ela, appOrder(p, { build: 'direct', extToken: undefined })))[0], 400);
    // The same checks as everywhere else.
    assert.equal((await buy(ela, iphone({ accepted: false })))[1].code, 'consent_required');
    assert.equal((await buy(ela, iphone({ priceKurus: p.priceKurus - 1 })))[1].code, 'price_changed');
    // The one-time link to the browser stays Android's.
    assert.equal((await linkFor(ela, { platform: 'ios', build: 'direct' }))[1].code, 'card_store_platform');
    assert.equal((await q('SELECT count(*) AS n FROM store_orders WHERE user_id = $1', [ela.user.id]))[0].n, '0');
    // The panel's switch closes it here too.
    await setStore(h, admin, { appLinks: false });
    assert.equal((await buy(ela, iphone()))[1].code, 'card_store_off');
    await setStore(h, admin, { appLinks: true, risk: { holdScore: 900, blockScore: 1000 } });
    // A token sent along isn't kept: nothing of an iPhone order goes to Google.
    const [st, a] = await buy(ela, iphone({ extToken: TOKEN }));
    assert.equal(st, 200, a.error);
    assert.equal(a.returnPath, `/order/${a.no}`);
    assert.equal((await q('SELECT ext_token FROM store_orders WHERE order_no = $1', [a.no]))[0].ext_token, null);
    const before = await coinsOf(h, ela.user.id);
    await settle(h, await login(h, ela), a.checkoutUrl.split('/').pop(), 'paid');
    assert.equal(await coinsOf(h, ela.user.id), before + p.coins + p.bonusCoins);
    assert.equal((await h.call('GET', `/api/wallet/card-store/order?no=${a.no}`, null, ela.session))[1].order.status, 'credited');
  });

  test('uygulama içinde ödeme: jeton bir kez yüklenir, sipariş Google jetonunu taşır, başkası göremez', async () => {
    // Every account of this file comes from one address: no look before crediting (riskOf).
    await setStore(h, admin, { risk: { holdScore: 900, blockScore: 1000 } });
    const eda = await buyer(h, 'Eda Kart');
    const p = await pkg(h, '1000');
    const body = appOrder(p);
    const [st, a] = await buy(eda, body);
    assert.equal(st, 200, a.error);
    // The same tap again: the same order.
    assert.equal((await buy(eda, body))[1].no, a.no);
    // Twice at the very same moment: one order; the second may come before its payment page is there and is told so.
    const twin = appOrder(p);
    const both = await Promise.all([buy(eda, twin), buy(eda, twin)]);
    assert.ok(both.some(([x]) => x === 200) && both.every(([x, j]) => x === 200 || j.code === 'order_opening'), JSON.stringify(both));
    assert.equal((await q('SELECT count(*) AS n FROM store_orders WHERE idem_key = $1', [twin.idem]))[0].n, '1');
    assert.equal(a.returnPath, `/order/${a.no}`);
    const at = (who) => h.call('GET', `/api/wallet/card-store/order?no=${a.no}`, null, who.session);
    assert.equal((await at(eda))[1].order.status, 'pending');
    assert.equal((await at(ada))[0], 404);
    const row = (await q('SELECT ext_token, consent FROM store_orders WHERE order_no = $1', [a.no]))[0];
    assert.equal(row.ext_token, TOKEN);
    assert.deepEqual([row.consent.terms, row.consent.instant, row.consent.version], [true, true, '2026-12-08']);
    const before = await coinsOf(h, eda.user.id);
    const cookie = await login(h, eda);
    await settle(h, cookie, a.checkoutUrl.split('/').pop(), 'paid');
    await settle(h, cookie, a.checkoutUrl.split('/').pop(), 'paid');
    assert.equal(await coinsOf(h, eda.user.id), before + p.coins + p.bonusCoins);
    const o = (await at(eda))[1].order;
    assert.deepEqual(o, { no: a.no, status: 'credited', coins: p.coins, bonusCoins: p.bonusCoins });
    // The finished order's own tap again opens nothing to pay.
    assert.equal((await buy(eda, body))[1].code, 'order_closed');
  });

  test('uygulama içinde yazılan miktar: sunucunun hesabı, hediyesiyle', async () => {
    await setStore(h, admin, { limits: { orderMaxKurus: 10_000_000, dailyKurus: 10_000_000, monthlyKurus: 10_000_000, newAccountDailyKurus: 10_000_000, kycMonthlyKurus: 0 } });
    const [, tab] = await h.call('GET', '/api/wallet/card-store?inApp=1', null, ada.session);
    const c = tab.custom;
    const coins = 150_000;
    const quote = { code: 'custom', coins, bonusCoins: Math.floor((coins * c.bonusPercent) / 100), priceKurus: Math.ceil((coins * c.per1000Kurus) / 1000), currency: 'TRY' };
    const cem = await buyer(h, 'Cem Kart');
    assert.equal((await buy(cem, appOrder({ ...quote, bonusCoins: quote.bonusCoins + 1 })))[1].code, 'price_changed');
    const [st, j] = await buy(cem, appOrder(quote));
    assert.equal(st, 200, j.error);
  });

  test('sipariş nereden verildi: Android, iPhone sürümümüz ya da site; personel etiketi, süzgeci, raporu ve ayrı toplamları görür', async () => {
    await setStore(h, admin, { risk: { holdScore: 900, blockScore: 1000 } });
    const p = await pkg(h, '1000');
    const nil = await buyer(h, 'Nil Kart');
    const cookie = await login(h, nil);
    const pay = (url) => settle(h, cookie, url.split('/').pop(), 'paid');
    // Google's token sent with an iPhone order says nothing; a site order can't name itself an app's.
    const [, android] = await buy(nil, appOrder(p, { channel: 'web' }));
    const [, iphone] = await buy(nil, appOrder(p, { platform: 'ios', build: 'direct' }));
    const site = await order(h, cookie, p, nil, { channel: 'android', platform: 'android' });
    await pay(android.checkoutUrl);
    await pay(iphone.checkoutUrl);
    await pay(site.checkoutUrl);

    const list = async (x = '') => {
      const [st, j] = await h.call('GET', `/api/admin/store/orders?q=${nil.no}${x}`, null, admin.session);
      assert.equal(st, 200, j.error);
      return Object.fromEntries(j.orders.map((o) => [o.no, o.channel]));
    };
    const all = { [android.no]: 'android', [iphone.no]: 'iphone', [site.order.no]: 'web' };
    assert.deepEqual(await list(), all);
    assert.deepEqual(await list('&channel=app'), { [android.no]: 'android', [iphone.no]: 'iphone' });
    assert.deepEqual(await list('&channel=web'), { [site.order.no]: 'web' });
    assert.deepEqual(await list('&channel=iphone'), { [iphone.no]: 'iphone' });
    assert.equal((await h.call('GET', '/api/admin/store/orders?channel=x', null, admin.session))[0], 400);
    assert.equal((await h.call('GET', `/api/admin/store/order?no=${iphone.no}`, null, admin.session))[1].order.channel, 'iphone');
    // The buyer's own view doesn't carry it.
    assert.equal('channel' in site.order, false);

    const day = new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10);
    const csv = async (x) => (await h.call('GET', `/api/admin/store/orders-csv?from=${day}&to=${day}&q=${nil.no}${x}`, null, admin.session))[1].csv.trim().split('\r\n');
    const lines = await csv('');
    assert.match(lines[0], /,nereden$/);
    assert.deepEqual(lines.slice(1).map((l) => l.split(',').at(-1)), ['"Uygulama (Android)"', '"Uygulama (iPhone)"', '"Site"']);
    assert.equal((await csv('&channel=app')).length, 3);

    // The totals are real money's only: made real for the look, as in the Google report's test.
    const totals = async () => (await h.call('GET', '/api/admin/store/summary', null, admin.session))[1].channels;
    const none = { sales: 0, grossKurus: 0, refunds: 0, refundedKurus: 0, netKurus: 0 };
    for (const t of ['today', 'week', 'month', 'all']) assert.deepEqual((await totals())[t], { android: none, iphone: none, web: none }, t);
    const nos = Object.keys(all);
    const real = (on) => q('UPDATE store_orders SET sandbox = $2 WHERE order_no = ANY($1)', [nos, !on]);
    await real(true);
    try {
      await q("UPDATE store_orders SET credited_at = now() - interval '40 days' WHERE order_no = $1", [site.order.no]);
      const c = await totals();
      const one = { sales: 1, grossKurus: p.priceKurus, refunds: 0, refundedKurus: 0, netKurus: p.priceKurus };
      assert.deepEqual(c.today, { android: one, iphone: one, web: none });
      assert.deepEqual(c.month, c.today);
      assert.deepEqual(c.all, { android: one, iphone: one, web: one });
    } finally {
      await q('UPDATE store_orders SET credited_at = now() WHERE order_no = $1', [site.order.no]);
      await real(false);
    }
  });

  test('bağlantı yalnız Android’e ve Google Play’in jetonuyla; adreste kimlik ya da ad yok', async () => {
    assert.deepEqual((await linkFor(ada, { platform: 'ios', extToken: TOKEN }))[1].code, 'card_store_platform');
    assert.equal((await linkFor(ada, { platform: 'android' }))[0], 400);
    assert.equal((await linkFor(ada, { platform: 'android', extToken: 'kısa' }))[0], 400);
    const [st, j] = await linkFor(ada);
    assert.equal(st, 200, j.error);
    assert.match(j.url, /\/store\/app\?t=[A-Za-z0-9_-]{43}$/);
    assert.ok(!j.url.includes(ada.no) && !j.url.includes(ada.user.id));
    const rows = await q('SELECT ticket_hash, ext_token, platform FROM store_app_links WHERE user_id = $1', [ada.user.id]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].ext_token, TOKEN);
    // Only the hash is kept.
    assert.ok(!rows[0].ticket_hash.includes(j.url.split('t=')[1]));
  });

  test('bağlantı tarayıcıyı bir kez açar: oturum çerezi, adresten bilet kalkar; ikinci açış ve önizleme kod girişine', async () => {
    const [, j] = await linkFor(ada);
    // A link preview (HEAD) uses nothing up.
    assert.deepEqual((await open(j.url, { method: 'HEAD' })).slice(0, 2), [303, '/store/login']);
    const [st, to, set, ref] = await open(j.url);
    assert.deepEqual([st, to, ref], [303, '/store', 'no-referrer']);
    const cookie = /sc_store=[^;]+/.exec(set)?.[0];
    assert.ok(cookie, 'mağaza oturumu');
    const [, me] = await storeCall(h, 'GET', '/api/store/me', null, cookie);
    assert.equal(me.account.publicNo, ada.no);
    const again = await open(j.url);
    assert.deepEqual([again[0], again[1], /sc_store=/.test(again[2])], [303, '/store/login', false]);
    // A made-up or expired ticket too.
    assert.equal((await open(`${h.base}/store/app?t=${'x'.repeat(43)}`))[1], '/store/login');
    const [, old] = await linkFor(ada);
    await q("UPDATE store_app_links SET expires_at = now() - interval '1 second' WHERE used_at IS NULL");
    assert.equal((await open(old.url))[1], '/store/login');
    // The browser already signed in as Ada keeps that session; someone else's session there ends.
    const [, j2] = await linkFor(ada);
    const [, , set2] = await open(j2.url, { cookie });
    assert.equal(set2, '', 'aynı kişinin oturumu kalır');
    const bora = await buyer(h, 'Bora Kart');
    const [, j3] = await linkFor(bora);
    const [, , set3] = await open(j3.url, { cookie });
    assert.match(set3, /sc_store=/);
    assert.equal((await storeCall(h, 'GET', '/api/store/me', null, cookie))[0], 401, 'Ada’nın bu tarayıcıdaki oturumu kapandı');
  });

  test('uygulamanın açtığı oturumdaki sipariş Google jetonunu taşır, Google’a bildirilir; iadesi de; bir kez', async () => {
    const [, j] = await linkFor(ada);
    const cookie = /sc_store=[^;]+/.exec((await open(j.url))[2])[0];
    const p = await pkg(h, '1000');
    const o = await order(h, cookie, p, ada);
    const row = (await q('SELECT id, ext_token FROM store_orders WHERE order_no = $1', [o.order.no]))[0];
    assert.equal(row.ext_token, TOKEN);
    await settle(h, cookie, o.paymentId, 'paid');
    // A test server's payments are sandbox and never reported (the round after the credit found nothing): this one is
    // made a real one to see the report, between the mock's events (which must match the order's sandbox flag).
    assert.equal(google.reports.length, 0);
    const real = (on) => q('UPDATE store_orders SET sandbox = $2 WHERE id = $1', [row.id, !on]);
    // Another credited order asks for a round at once, as the reconcile round does every minute (someone else's: after
    // a refund, Ada's next order waits for a look).
    const other = await buyer(h, 'Can Kart');
    const kick = async () => {
      const [, k] = await linkFor(other);
      const c2 = /sc_store=[^;]+/.exec((await open(k.url))[2])[0];
      const o2 = await order(h, c2, p, other);
      await settle(h, c2, o2.paymentId, 'paid');
    };
    await real(true);
    google.fail = 1;
    await kick();
    // Google unavailable: kept on the order, tried again by the next round.
    assert.match(await until(async () => (await q('SELECT ext_error FROM store_orders WHERE id = $1', [row.id]))[0].ext_error), /google 503/);
    await kick();
    await until(() => google.reports.some((r) => r.id === o.order.no));
    const rep = google.reports.find((r) => r.id === o.order.no).body;
    assert.equal(rep.oneTimeTransaction.externalTransactionToken, TOKEN);
    assert.deepEqual(rep.userTaxAddress, { regionCode: 'TR' });
    // 200,00 TL with 20 % KDV: 166,67 + 33,33, in micros.
    assert.deepEqual([rep.originalPreTaxAmount, rep.originalTaxAmount], [{ priceMicros: '166670000', currency: 'TRY' }, { priceMicros: '33330000', currency: 'TRY' }]);
    // Written once Google's answer is back: a moment after the report arrived there.
    await until(async () => (await q('SELECT ext_reported_at FROM store_orders WHERE id = $1', [row.id]))[0].ext_reported_at);
    // The sandbox orders of the other sessions aren't reported.
    assert.equal(google.reports.length, 1);
    await real(false);
    await settle(h, cookie, o.paymentId, 'refund');
    assert.equal((await q('SELECT status FROM store_orders WHERE id = $1', [row.id]))[0].status, 'refunded');
    await real(true);
    await kick();
    await until(async () => (await q('SELECT ext_refund_reported_at FROM store_orders WHERE id = $1', [row.id]))[0].ext_refund_reported_at);
    assert.deepEqual(Object.keys(google.refunds[0].body).sort(), ['fullRefund', 'refundTime']);
    await kick();
    assert.deepEqual([google.reports.length, google.refunds.length], [1, 1], 'bir kez bildirilir');
    // The panel sees how it goes.
    const [, view] = await h.call('GET', '/api/admin/store/settings', null, admin.session);
    assert.deepEqual(view.google, { on: true, reported: 1, waiting: 0, failing: 0 });
    // A sandbox order again, as its purchase is (the money checks compare them).
    await real(false);
  });

  test('her jeton yüklemesi bir kez, para sesli kategoride haber verir (kart, yönetim yüklemesi)', async () => {
    const notes = async (who) => q("SELECT ref, body, data FROM team_notices WHERE target = $1 AND category = 'topup' ORDER BY id", [who.user.id]);
    await until(async () => (await notes(ada))[0]); // written just after the payment
    assert.equal((await notes(ada)).length, 1, 'Ada’nın kart ödemesi');
    const deniz = await buyer(h, 'Deniz Kart');
    const [, j] = await linkFor(deniz);
    const cookie = /sc_store=[^;]+/.exec((await open(j.url))[2])[0];
    const o = await order(h, cookie, await pkg(h, '1000'), deniz);
    await settle(h, cookie, o.paymentId, 'paid');
    const mine = await until(async () => (await notes(deniz))[0]);
    assert.match(mine.ref, /^topup:web:\d+$/);
    assert.match(mine.body, /^Kredi kartıyla aldığın 1\.000 jeton hesabına yüklendi\.\nSipariş: SC-\w+\nBu bir test ödemesi/);
    assert.equal(mine.data.source, 'web');
    // A webhook copy, or the same payment again: no second notice.
    const coins = await coinsOf(h, deniz.user.id);
    await storeCall(h, 'POST', '/api/store/mock/settle', { id: o.paymentId, outcome: 'paid' }, cookie);
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(await coinsOf(h, deniz.user.id), coins);
    assert.equal((await notes(deniz)).length, 1);

    // A management load through a Coins Bank account, and the bank's stock.
    const bank = await h.account('Kart Bankası', 'coins_bank');
    await h.call('POST', '/api/admin/jeton/wholesale', { bank: bank.user.id, coins: 50_000, paymentRef: 'URETIM-K', ref: crypto.randomBytes(4).toString('hex') }, admin.session);
    const ref = crypto.randomBytes(5).toString('hex');
    const body = { bank: bank.user.id, to: ada.user.id, coins: 2_500, valueTl: 550, ref };
    assert.equal((await h.call('POST', '/api/admin/jeton/load', body, admin.session))[0], 200);
    assert.equal((await h.call('POST', '/api/admin/jeton/load', body, admin.session))[0], 200);
    const loadsOf = async () => (await notes(ada)).filter((n) => n.ref.startsWith('topup:admin_load:'));
    await until(async () => (await loadsOf()).length);
    await new Promise((r) => setTimeout(r, 200));
    const loads = await loadsOf();
    assert.equal(loads.length, 1, 'aynı yükleme ikinci kez haber vermez');
    assert.match(loads[0].body, /^SimilarClub yönetimi hesabına 2\.500 jeton yükledi\./);
    assert.match((await until(async () => (await notes(bank))[0])).body, /^Coins Bank stoğuna 50\.000 jeton eklendi\./);
  });
});
