// İlk alıcılar (ad-buyers.mjs, docs/ILK_ALICI.md): who made their first real payment in their first 24 hours and 7 days,
// by where they came from. One payment told three times is one sale, a second way of paying is no second buyer, a payer
// other than the coins' owner (Coins Bank) is apart, a refund leaves the buyer and takes the money, and a stay in a room
// counts its connected seconds alone. Purchases go through the real routes (fake stores), dates are then moved back.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { startApi } from './harness.mjs';
import { fakeStores } from './fake-stores.mjs';
import { SECRET, buyer, login, order, orderNow, pkg, setStore, settle, staffOf } from './web-store-kit.mjs';
import { PANEL_ROUTES } from '../panel.mjs';

const stores = await fakeStores();
const h = startApi(
  { ...stores.env, STORE_MOCK_SECRET: SECRET, STORE_RECONCILE_MS: '0', STORE_SETTINGS_CACHE_MS: '0', RATE_STORE_ORDERS: '1000', RATE_STORE_LOGIN: '1000' },
  { moneyCheck: false },
);
const sql = (s, v = []) => h.sql.query(s, v);
const day = (ago) => new Date(Date.now() + 3 * 3600e3 - ago * 864e5).toISOString().slice(0, 10);
let n = 0;
let admin;
const boss = async () => (admin ??= await staffOf(h));

/** Signed up `days` ago. */
async function person(days, source, { gender = 'Erkek', a = null } = {}) {
  const u = a ?? (await h.signUp(`A${++n}`));
  await sql("UPDATE users SET gender = $3, birth_date = '1990-05-05', created_at = now() - make_interval(secs => $2::float8 * 86400) WHERE id = $1", [u.user.id, days, gender]);
  if (source) await sql('INSERT INTO user_install_source (user_id, source) VALUES ($1, $2)', [u.user.id, source]);
  return u;
}
/** A verified payment `hours` after the sign-up. */
const paid = (u, hours, tl, x = {}) =>
  sql(
    `INSERT INTO purchases (user_id, platform, product_id, transaction_id, coins, status, sandbox, price_tl, created_at)
     SELECT id, $2, 'p', $3, 100, $4, $5, $6, created_at + make_interval(secs => $7::float8 * 3600) FROM users WHERE id = $1`,
    [u.user.id, x.platform ?? 'android', `ab${++n}`, x.status ?? 'credited', x.sandbox ?? false, tl, hours],
  );
/** In a room from `from` seconds after the sign-up, for `secs`. */
const stay = (u, from, secs, room = 'oda-1') =>
  sql(
    `INSERT INTO presence_log (user_id, room, joined_at, left_at, seconds)
     SELECT id, $2, created_at + make_interval(secs => $3), created_at + make_interval(secs => $3 + $4), $4 FROM users WHERE id = $1`,
    [u.user.id, room, from, secs],
  );
const ask = async (from = day(60), to = day(0), session = null) => h.call('GET', `/api/admin/ads/first-buyers?${new URLSearchParams({ from, to })}`, null, session ?? (await boss()).session);
const clean = () => sql("UPDATE users SET created_at = now() - interval '900 days' WHERE created_at > now() - interval '200 days'");
/** The report of the people made since the last clean(), one source's line. */
async function line(source = 'google', gender = 'Erkek') {
  const [st, j] = await ask();
  assert.equal(st, 200, j.error);
  return { ...j.rows.find((r) => r.source === source && r.gender === gender), all: j };
}
const has = (got, want) => assert.deepEqual(Object.fromEntries(Object.keys(want).map((k) => [k, got[k]])), want);

describe('İlk alıcı: satış', () => {
  test('aynı Play siparişi üç kez, aynı kişinin ikinci alımı kartla, başkasının iptali: 2 satış, 1 ilk alıcı', async () => {
    await clean();
    const b = await buyer(h, 'İki yoldan alan');
    const buy = () => h.call('POST', '/api/wallet/purchase', { platform: 'android', productId: 'coins_1000', token: 'ilk-alici-siparisi-0001' }, b.session);
    const answers = [await buy(), ...(await Promise.all([buy(), buy()]))];
    for (const [st, j] of answers) assert.equal(st, 200, j.error);
    assert.deepEqual(answers.map(([, j]) => j.replay).sort(), [false, true, true]);

    await setStore(h, await boss(), { enabled: true });
    const cookie = await login(h, b);
    const o = await order(h, cookie, await pkg(h, '1000'), b);
    await settle(h, cookie, o.paymentId);
    assert.equal((await orderNow(h, cookie, o.order.no)).status, 'credited');
    const other = await buyer(h, 'Vazgeçen');
    const otherCookie = await login(h, other);
    const o2 = await order(h, otherCookie, await pkg(h, '1000'), other);
    await settle(h, otherCookie, o2.paymentId, 'failed');
    // The mock provider's money is play money: made real here, as Stripe's is.
    await sql('UPDATE store_orders SET sandbox = false');
    await sql("UPDATE purchases SET sandbox = false WHERE platform = 'web'");
    for (const a of [b, other]) await person(0.01, 'google', { a });
    const r = await line();
    assert.equal((await sql('SELECT count(*)::int AS c FROM purchases WHERE user_id = ANY($1)', [[b.user.id, other.user.id]])).rows[0].c, 2);
    has(r, { signups: 2 });
    has(r.d7, { ready: 0, buyers: 1, repeat: 1, checkout: 2, refundedFirst: 0, bank: 0 });
  });

  test('220 ve 440 TL satış, 110 TL kısmi iade: net 550 TL', async () => {
    await clean();
    const [a, b] = [await person(10, 'google'), await person(10, 'google')];
    await paid(a, 2, 220);
    await paid(b, 30, 440, { platform: 'web' });
    await sql(
      `INSERT INTO store_orders (order_no, user_id, package_id, package_code, package_rev, coins, price_kurus, currency, status, provider, sandbox, expires_at, idem_key, consent, paid_kurus, purchase_id, created_at)
       SELECT 'SC-KISMIIADE1', p.user_id, (SELECT min(id) FROM store_packages), 'x', 1, 100, 44000, 'TRY', 'credited', 'stripe', false, now(), 'k', '{}', 44000, p.id, p.created_at FROM purchases p WHERE p.user_id = $1`,
      [b.user.id],
    );
    // The provider tells the part given back so far; told again after a second part, the larger one holds.
    for (const k of [5000, 11000]) await sql("INSERT INTO store_reviews (order_id, kind, detail) SELECT id, 'mismatch', $1 FROM store_orders WHERE order_no = 'SC-KISMIIADE1'", [{ partialRefundKurus: k, paidKurus: 44000 }]);
    const r = await line();
    has(r.d7, { ready: 2, buyers: 2, repeat: 0, gross: 660, refund: 110, net: 550, top: 330, refundedFirst: 0 });
    has(r.d1, { ready: 2, buyers: 1, gross: 220, refund: 0, net: 220, top: 220 });
  });

  test('tam iade alıcıyı silmez, parasını siler; deneme ve mağaza testi satış değil; 24 ve 168 saatin sınırı', async () => {
    await clean();
    const a = await person(20, 'google');
    await paid(a, 1, 100, { status: 'refunded' });
    await paid(a, 400, 300); // after the week
    for (const x of [{ sandbox: true }, { platform: 'test' }]) await paid(await person(20, 'google'), 1, 999, x);
    await paid(await person(20, 'google'), 23.99, 10);
    await paid(await person(20, 'google'), 24.01, 20);
    await paid(await person(20, 'google'), 167.99, 40);
    await paid(await person(20, 'google'), 168.01, 80); // an old member's first payment is not this group's
    const r = await line();
    has(r, { signups: 7 });
    has(r.d1, { buyers: 2, refundedFirst: 1, gross: 110, refund: 100, net: 10 });
    has(r.d7, { buyers: 4, repeat: 0, refundedFirst: 1, gross: 170, refund: 100, net: 70, top: 40 });
  });

  test('parasını kimin verdiği bilinmeyen Coins Bank yüklemesi alıcı değil, ayrı sayılır; geri alınan ve bedava hiç', async () => {
    await clean();
    const bank = (await h.account('Banka', 'coins_bank')).user.id;
    const [a, b, c] = [await person(9, 'store'), await person(9, 'store'), await person(9, 'store')];
    const load = async (u, kind = 'bank_sale', reverses = null, from = bank, to = u.user.id) =>
      (await sql(`INSERT INTO coin_transfers (kind, from_user, to_user, coins, actor, ref, reverses, created_at) VALUES ($1, $2, $3, 50, $4, $5, $6, now() - interval '8 days') RETURNING id`, [kind, from, to, bank, `ab${++n}`, reverses])).rows[0].id;
    await load(a);
    await sql('INSERT INTO finance_outbox (key, event) VALUES ($1, $2)', [`jeton-satis-${await load(b)}-ikram`, {}]);
    await load(c);
    const r = await line('store');
    has(r.d7, { buyers: 0, bank: 2, gross: 0, net: 0 });
    assert.equal((await line('google')).signups, undefined, 'mağazadan gelen, reklama yazılmaz');
  });

  test('aynı anda iki ayrı ilk ödeme: bir alıcı, iki satış', async () => {
    await clean();
    const b = await buyer(h, 'Aynı anda');
    const got = await Promise.all(['a', 'b'].map((x) => h.call('POST', '/api/wallet/purchase', { platform: 'android', productId: 'coins_1000', token: `ayni-anda-iki-odeme-${x}` }, b.session)));
    for (const [st, j] of got) assert.equal(st, 200, j.error);
    await person(0.01, 'google', { a: b });
    has((await line()).d1, { buyers: 1, repeat: 1 });
  });
});

describe('İlk alıcı: oda ve adımlar', () => {
  test('599 saniye değil, 600 evet; yeniden bağlanınca kopuk süre sayılmaz; ayrı oda ve uzun ara ayrı oturum', async () => {
    await clean();
    const room10 = async (...stays) => {
      await clean();
      const u = await person(10, 'google');
      for (const s of stays) await stay(u, ...s);
      const { d1, d7 } = await line();
      return [d1.room, d1.room10, d7.room, d7.room10];
    };
    assert.deepEqual(await room10([60, 599]), [1, 0, 1, 0]);
    assert.deepEqual(await room10([60, 600]), [1, 1, 1, 1]);
    assert.deepEqual(await room10([0, 300], [360, 299]), [1, 0, 1, 0], '60 saniyelik kopma sayılmaz');
    assert.deepEqual(await room10([0, 300], [360, 300]), [1, 1, 1, 1]);
    assert.deepEqual(await room10([0, 300], [421, 300]), [1, 0, 1, 0], 'iki dakikadan uzun ara: başka oturum');
    assert.deepEqual(await room10([0, 300], [300, 300, 'oda-2']), [1, 0, 1, 0], 'başka oda');
    assert.deepEqual(await room10([0, 900, 'call-1']), [0, 0, 0, 0], 'arama oda değil');
    assert.deepEqual(await room10([86400 - 300, 700]), [1, 0, 1, 1], 'yalnız ilk 24 saatin içindeki kısmı');
    assert.deepEqual(await room10([86400 + 10, 700]), [0, 0, 1, 1]);
  });

  test('odada olan hâlâ sayılır', async () => {
    await clean();
    const u = await person(0.02, 'google');
    await sql("INSERT INTO room_presence (room, identity, joined_at) VALUES ('oda-7', $1, now() - interval '11 minutes')", [u.user.id]);
    has((await line()).d1, { ready: 0, room: 1, room10: 1 });
    await sql('DELETE FROM room_presence WHERE identity = $1', [u.user.id]);
  });

  test('elle yazan, araması bağlanan ve hediye gönderen; otomatik mesaj ve açılmayan arama sayılmaz', async () => {
    await clean();
    const to = (await h.signUp('Karşı')).user.id;
    await sql("UPDATE users SET created_at = now() - interval '900 days' WHERE id = $1", [to]);
    const [a, b, c, d, e] = await Promise.all([0, 0, 0, 0, 0].map(() => person(10, 'google')));
    const write = (u, source) => sql("INSERT INTO messages (sender, recipient, body, ref, source, created_at) VALUES ($1, $2, 'selam', $3, $4, now() - interval '9 days 20 hours')", [u.user.id, to, `ab${++n}`, source]);
    const call = (from, callee, started) => sql("INSERT INTO calls (kind, mode, caller, callee, payer, price, status, ref, created_at, started_at, ended_at) VALUES ('match', 'voice', $1, $2, $1, 0, 'ended', $3, now() - interval '8 days', CASE WHEN $4 THEN now() - interval '8 days' END, now() - interval '8 days')", [from, callee, `ab${++n}`, started]);
    await write(a, 'manual');
    await write(b, 'auto_opener');
    await call(to, c.user.id, true);
    await call(d.user.id, to, false);
    await sql("INSERT INTO gift_events (sender, recipient, gift_id, count, unit_price, total, ref, created_at) VALUES ($1, $2, 'rose', 1, 1, 1, $3, now() - interval '8 days')", [e.user.id, to, `ab${++n}`]);
    const r = await line();
    has(r.d1, { talk: 1, gift: 0 });
    has(r.d7, { talk: 2, gift: 1, room: 0 });
  });

  test('mağaza adımı: aynı açılış bir kez, yalnız yeni üyeden; bozuk istek 400, oturumsuz 401; hesapla silinir', async () => {
    await clean();
    const a = await h.signUp('Adım');
    const step = (who, body) => h.call('POST', '/api/me/shop-step', body, who?.session);
    assert.deepEqual(await step(a, { step: 'view', ref: 'acilis-0001' }), [200, { saved: true }]);
    assert.deepEqual(await step(a, { step: 'view', ref: 'acilis-0001' }), [200, { saved: false }]);
    await person(0.01, 'google', { a });
    has((await line()).d7, { view: 1, checkout: 0, buyers: 0 });
    assert.deepEqual(await step(a, { step: 'checkout', ref: 'deneme-0001' }), [200, { saved: true }]);
    const r = await line();
    has(r.d7, { view: 1, checkout: 1, buyers: 0 });
    assert.equal(r.all.stepsSince, day(0));
    for (const x of [{}, { step: 'buy', ref: 'acilis-0002' }, { step: 'view' }, { step: 'view', ref: 'x' }, { step: 'view', ref: "a'; DROP TABLE" }]) assert.equal((await step(a, x))[0], 400);
    assert.equal((await step(null, { step: 'view', ref: 'acilis-0003' }))[0], 401);
    const old = await person(9, 'google');
    assert.deepEqual(await step(old, { step: 'view', ref: 'acilis-0004' }), [200, { saved: false }]);
    assert.equal((await h.call('DELETE', '/api/me', null, a.session))[0], 200);
    await sql('DELETE FROM shop_steps WHERE user_id NOT IN (SELECT id FROM users WHERE deleted_at IS NULL)');
  });
});

describe('İlk alıcı: rapor', () => {
  test('kaynak, cinsiyet, gün, odaya giren ve girmeyen; süresi dolmayan belli; kimlik yok', async () => {
    await clean();
    assert.ok(PANEL_ROUTES.has('GET /api/admin/ads/first-buyers'));
    const [a, b, c, w, x] = [await person(10, 'google'), await person(10, 'google'), await person(3, 'google'), await person(10, 'google', { gender: 'Kadın' }), await person(10, null)];
    await stay(a, 60, 700);
    await paid(a, 5, 50);
    await paid(c, 5, 25);
    await paid(x, 5, 75);
    const { all: j } = await line();
    const google = j.rows.find((r) => r.source === 'google' && r.gender === 'Erkek');
    assert.deepEqual([google.signups, google.d1.ready, google.d7.ready, google.d7.buyers, google.d7.net], [3, 3, 2, 2, 75]);
    assert.equal(j.rows.find((r) => r.gender === 'Kadın').d7.buyers, 0);
    assert.deepEqual(j.rows.find((r) => r.source === 'unknown').d7.buyers, 1, 'kaynağı bilinmeyen ayrı');
    assert.deepEqual(j.rooms.filter((r) => r.source === 'google' && r.gender === 'Erkek').map((r) => [r.room, r.signups, r.ready, r.buyers]), [[false, 2, 1, 1], [true, 1, 1, 1]]);
    assert.deepEqual(j.days.filter((r) => r.source === 'google').map((r) => [r.day, r.signups, r.d7.buyers]), [[day(10), 3, 1], [day(3), 1, 1]]);
    assert.ok(![a, b, c, w, x].some((p) => JSON.stringify(j).includes(p.user.id)), 'yalnız toplam sayı');
    // Seen lately, paying or not.
    assert.ok(j.active.men7 >= 4 && j.active.streamers7 === 0 && j.active.streamers1 === 0 && j.active.men1 <= j.active.men7, JSON.stringify(j.active));
  });

  test('yalnız yönetici; bozuk ya da çok uzun aralık 400', async () => {
    for (const [f, t] of [['', ''], ['2026-02-30', '2026-03-01'], ['2026-12-02', '2026-12-01'], ['2020-01-01', '2026-01-01']]) assert.equal((await ask(f, t))[0], 400, `${f} ${t}`);
    assert.equal((await ask(day(5), day(1), (await h.signUp('Üye')).session))[0], 403);
    assert.equal((await h.call('GET', `/api/admin/ads/first-buyers?from=${day(5)}&to=${day(1)}`))[0], 401);
    assert.deepEqual((await ask(day(800), day(799)))[1].rows, []);
  });
});
