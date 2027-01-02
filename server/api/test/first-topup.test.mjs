// Google ölçümü (first-topup.mjs, docs/GOOGLE_OLCUMU.md): an account's first real payment is answered "first" to one
// reference only, whatever the way of paying, the number of payments at once, the phone or the repeats.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { startApi } from './harness.mjs';
import { fakeStores } from './fake-stores.mjs';
import { SECRET, buyer, login, order, orderNow, pkg, setStore, settle, staffOf } from './web-store-kit.mjs';

const stores = await fakeStores();
const h = startApi(
  { ...stores.env, STORE_MOCK_SECRET: SECRET, STORE_RECONCILE_MS: '0', STORE_SETTINGS_CACHE_MS: '0', RATE_STORE_ORDERS: '1000', RATE_STORE_LOGIN: '1000' },
  { moneyCheck: false },
);
after(() => stores.close?.());
const sql = (s, v = []) => h.sql.query(s, v);
let n = 0;
const ref = () => `deneme-ref-${++n}`;
const ask = async (u, r = ref(), age = 3600) => {
  const [st, j] = await h.call('POST', '/api/me/first-topup', { ref: r, age }, u.session);
  assert.equal(st, 200, j.error);
  return j;
};
const YES = { first: true, over: true };
const NO = { first: false, over: true };
const WAIT = { first: false, over: false };
const pay = (u, hoursAgo = 0, x = {}) =>
  sql(
    `INSERT INTO purchases (user_id, platform, product_id, transaction_id, coins, status, sandbox, price_tl, created_at)
     VALUES ($1, $2, 'p', $3, 100, $4, $5, 220, now() - make_interval(secs => $6::float8 * 3600))`,
    [u.user.id, x.platform ?? 'android', `ft${++n}`, x.status ?? 'credited', x.sandbox ?? false, hoursAgo],
  );

describe('İlk ödeme bir kez söylenir', () => {
  test('ödeme yokken bekler; aynı Play siparişi üç kez ve ikinci alım yine tek ilk ödemedir', async () => {
    const u = await buyer(h, 'İlk alan');
    const mine = ref();
    assert.deepEqual(await ask(u, mine), WAIT);
    const buy = () => h.call('POST', '/api/wallet/purchase', { platform: 'android', productId: 'coins_1000', token: 'ilk-odeme-siparisi-0001' }, u.session);
    for (const [st] of await Promise.all([buy(), buy(), buy()])) assert.equal(st, 200);
    assert.deepEqual(await ask(u, mine), YES);
    assert.deepEqual(await ask(u, mine), YES, 'kaybolan cevap aynı numarayla yine alınır');
    assert.deepEqual(await ask(u), NO, 'başka telefon');
    await pay(u);
    assert.deepEqual(await ask(u), NO);
  });

  test('sitede kartla ödenen de ilk ödemedir', async () => {
    const u = await buyer(h, 'Karttan alan');
    await setStore(h, await staffOf(h), { enabled: true });
    const cookie = await login(h, u);
    const o = await order(h, cookie, await pkg(h, '1000'), u);
    await sql("UPDATE purchases SET sandbox = false WHERE platform = 'web'");
    assert.deepEqual(await ask(u), WAIT, 'ödenmemiş sipariş');
    await settle(h, cookie, o.paymentId);
    assert.equal((await orderNow(h, cookie, o.order.no)).status, 'credited');
    // The mock provider's money is play money: made real here, as Stripe's is.
    await sql("UPDATE purchases SET sandbox = false WHERE platform = 'web'");
    const mine = ref();
    await settle(h, cookie, o.paymentId);
    assert.deepEqual([await ask(u, mine), await ask(u)], [YES, NO]);
  });

  test('aynı anda iki ödeme ve iki telefon: tek evet', async () => {
    const u = await h.signUp('Eşzamanlı');
    await Promise.all([pay(u), pay(u, 0, { platform: 'web' })]);
    const got = await Promise.all(Array.from({ length: 8 }, () => ask(u)));
    assert.equal(got.filter((x) => x.first).length, 1);
    assert.ok(got.every((x) => x.over));
  });

  test('izinden önceki ödeme, eski alıcı ve iade edilen: söylenmez', async () => {
    const before = await h.signUp('İzinden önce');
    await pay(before, 2);
    assert.deepEqual(await ask(before, ref(), 3600), NO);
    const old = await h.signUp('Eski alıcı');
    await pay(old, 24 * 30);
    await pay(old, 0);
    assert.deepEqual(await ask(old, ref(), 1e9), NO);
    const back = await h.signUp('İade');
    await pay(back, 0, { status: 'refunded' });
    assert.deepEqual(await ask(back), NO);
    assert.equal((await sql('SELECT count(*)::int AS n FROM first_topup_claims WHERE user_id = ANY($1)', [[before, old, back].map((u) => u.user.id)])).rows[0].n, 0);
  });

  test('deneme ve test ödemesi ödeme değildir', async () => {
    const u = await h.signUp('Deneme');
    await pay(u, 0, { sandbox: true });
    await pay(u, 0, { platform: 'test' });
    assert.deepEqual(await ask(u), WAIT);
  });

  test('girişsiz ve bozuk istek reddedilir; hesap silinince kayıt da silinir', async () => {
    assert.equal((await h.call('POST', '/api/me/first-topup', { ref: ref(), age: 1 }))[0], 401);
    const u = await h.signUp('Silinen');
    for (const b of [{}, { ref: 'kısa', age: 1 }, { ref: ref(), age: -1 }, { ref: ref(), age: 1.5 }, { ref: ref(), age: '9' }]) assert.equal((await h.call('POST', '/api/me/first-topup', b, u.session))[0], 400);
    await pay(u);
    assert.deepEqual(await ask(u), YES);
    const src = (await import('node:fs')).readFileSync(new URL('../social.mjs', import.meta.url), 'utf8');
    assert.match(src, /DELETE FROM first_topup_claims WHERE user_id = \$1/);
  });
});
