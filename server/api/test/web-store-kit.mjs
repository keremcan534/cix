// Shared steps of the web store's tests (web-store*.test.mjs): a buyer signed in with the code the app shows, the
// store opened by staff, an order paid through the mock provider.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

export const SECRET = 'mock-secret-for-tests-0123456789abcdef';
export const TERMS = '2026-12-08';

/** [status, json, setCookie] of a store request, as the store's own page sends it. */
export async function storeCall(h, method, path, body, cookie = '', headers = {}) {
  const r = await fetch(h.base + path, {
    method,
    headers: { 'content-type': 'application/json', 'x-store-request': '1', ...(cookie ? { cookie } : {}), ...headers },
    body: body === undefined || body === null ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  const text = await r.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { text };
  }
  return [r.status, json, r.headers.get('set-cookie') ?? ''];
}

/** An adult account with a session (the app's) and its 12-digit number. */
export async function buyer(h, name = 'Alıcı', { birth = '1990-05-05', country = null } = {}) {
  const a = await h.account(name);
  await h.sql.query('UPDATE users SET birth_date = $2 WHERE id = $1', [a.user.id, birth]);
  if (country) await h.sql.query('INSERT INTO profile_extras (user_id, country) VALUES ($1, $2) ON CONFLICT (user_id) DO UPDATE SET country = EXCLUDED.country', [a.user.id, country]);
  const no = String((await h.sql.query('SELECT public_no FROM users WHERE id = $1', [a.user.id])).rows[0].public_no);
  return { ...a, no };
}

/** The code the app shows for the newest sign-in of `userId` (its SimilarClub notice). */
export async function codeOf(h, userId) {
  const r = await h.sql.query("SELECT body FROM team_notices WHERE target = $1 AND ref LIKE 'store-login:%' ORDER BY id DESC LIMIT 1", [userId]);
  return /(\d{6})/.exec(r.rows[0]?.body ?? '')?.[1] ?? null;
}

/** Signs `b` in to the store; returns the cookie header to send. */
export async function login(h, b) {
  const [s1, j1] = await storeCall(h, 'POST', '/api/store/login/start', { publicNo: b.no });
  assert.equal(s1, 200, j1.error);
  const [s2, j2, set] = await storeCall(h, 'POST', '/api/store/login/verify', { challenge: j1.challenge, code: await codeOf(h, b.user.id) });
  assert.equal(s2, 200, j2.error);
  const m = /sc_store=([^;]+)/.exec(set);
  assert.ok(m, 'oturum çerezi');
  return `sc_store=${m[1]}`;
}

/** An admin account whose session is new (step-up holds), made once per test file. */
export async function staffOf(h, name = 'Mağaza Yöneticisi') {
  return h.account(name, 'admin');
}

/** Store settings changed by `admin` (confirming a risky change). */
export async function setStore(h, admin, changes) {
  const [st, view] = await h.call('GET', '/api/admin/store/settings', null, admin.session);
  assert.equal(st, 200, view.error);
  const [st2, j] = await h.call('POST', '/api/admin/store/settings', { changes, reason: 'Test ayarı', baseV: view.v, confirm: true }, admin.session);
  assert.equal(st2, 200, j.error);
  return j;
}

/** The package as the catalog shows it. */
export async function pkg(h, code) {
  const [, cat] = await storeCall(h, 'GET', '/api/store/catalog');
  return cat.packages.find((p) => p.code === code);
}

/** An order body for package `p` as the page sends it. */
export const orderBody = (p, b, extra = {}) => ({
  package: p.code,
  priceKurus: p.priceKurus,
  currency: p.currency,
  coins: p.coins,
  bonusCoins: p.bonusCoins,
  idem: crypto.randomBytes(12).toString('hex'),
  publicNo: b.no,
  consent: { terms: true, instant: true, version: TERMS },
  lang: 'tr',
  ...extra,
});

/** Opens an order; returns { order, checkoutUrl, paymentId } (the mock's payment id from the checkout address). */
export async function order(h, cookie, p, b, extra = {}) {
  const [st, j] = await storeCall(h, 'POST', '/api/store/orders', orderBody(p, b, extra), cookie);
  assert.equal(st, 200, j.error);
  return { ...j, paymentId: j.checkoutUrl.split('/').pop() };
}

/** The mock "provider" settles the payment (as its page's buttons do). */
export async function settle(h, cookie, paymentId, outcome = 'paid', opts = {}) {
  const [st, j] = await storeCall(h, 'POST', '/api/store/mock/settle', { id: paymentId, outcome, ...opts }, cookie);
  assert.equal(st, 200, j.error);
  return j;
}

/** The order as its buyer sees it (asking the provider when still pending). */
export async function orderNow(h, cookie, no) {
  const [st, j] = await storeCall(h, 'GET', `/api/store/order?no=${no}`, null, cookie);
  assert.equal(st, 200, j.error);
  return j.order;
}

export const coinsOf = async (h, userId) => Number((await h.sql.query('SELECT coins FROM users WHERE id = $1', [userId])).rows[0].coins);

/** Waits until `fn` resolves truthy (polls every 50 ms). */
export async function until(fn, ms = 5000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('beklenen durum gelmedi');
    await new Promise((r) => setTimeout(r, 50));
  }
}
