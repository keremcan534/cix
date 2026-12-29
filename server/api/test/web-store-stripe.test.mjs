// Web mağazası with Stripe (payments/stripe.mjs, docs/STRIPE.md) against a fake Stripe API in this process: the hosted
// Checkout Session the order opens, signed webhooks (copies, forgeries, replays, an event before our own save), the
// session read again from Stripe instead of the event's copy, holds (amount, test/live, card country), polling when no
// webhook comes, refunds and disputes, and a Stripe outage.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';

import { startApi } from './harness.mjs';
import { buyer, coinsOf, login, orderBody, orderNow, pkg, setStore, staffOf, storeCall, until } from './web-store-kit.mjs';
import { eventOfSession, formOf, verifySignature } from '../payments/stripe.mjs';

const WHSEC = 'whsec_test_0123456789abcdef0123456789abcdef';
const KEY = 'sk_test_fake0123456789abcdefghij';

// --- The fake Stripe -------------------------------------------------------------------------------------------
const fake = { sessions: new Map(), charges: new Map(), requests: [], idem: new Map(), down: false, refunds: [], balance: null, payouts: [], refuse: {} };

/** Stripe's form body back into an object (a[b][0][c]=v). */
function parseForm(text) {
  const out = {};
  for (const [k, v] of new URLSearchParams(text)) {
    const path = k.replace(/\]/g, '').split('[');
    let o = out;
    path.forEach((p, i) => {
      if (i === path.length - 1) o[p] = v;
      else o = o[p] ??= /^\d+$/.test(path[i + 1]) ? [] : {};
    });
  }
  return out;
}

const expanded = (s) => {
  const ch = s.chargeId ? fake.charges.get(s.chargeId) : null;
  return {
    ...s.obj,
    payment_intent: s.obj.payment_intent ? { id: s.obj.payment_intent, object: 'payment_intent', status: s.piStatus ?? 'requires_payment_method', metadata: { order_no: s.obj.client_reference_id }, latest_charge: ch } : null,
  };
};

const server = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  const send = (st, j) => {
    res.writeHead(st, { 'content-type': 'application/json' });
    res.end(JSON.stringify(j));
  };
  const url = new URL(req.url, 'http://x');
  fake.requests.push({ method: req.method, path: url.pathname, auth: req.headers.authorization, version: req.headers['stripe-version'] ?? null, idem: req.headers['idempotency-key'] ?? null, body: parseForm(body), query: url.search });
  if (req.headers.authorization !== `Bearer ${KEY}`) return send(401, { error: { message: 'Invalid API Key provided' } });
  if (fake.down) return send(500, { error: { message: 'Something went wrong' } });
  if (req.method === 'POST' && url.pathname === '/v1/checkout/sessions') {
    const idem = req.headers['idempotency-key'];
    if (idem && fake.idem.has(idem)) return send(200, fake.idem.get(idem));
    const p = parseForm(body);
    const id = `cs_test_${crypto.randomBytes(12).toString('hex')}`;
    const obj = {
      id,
      object: 'checkout.session',
      url: `https://checkout.stripe.com/c/pay/${id}`,
      status: 'open',
      payment_status: 'unpaid',
      livemode: false,
      amount_total: Number(p.line_items[0].price_data.unit_amount),
      currency: p.line_items[0].price_data.currency,
      client_reference_id: p.client_reference_id,
      metadata: p.metadata,
      payment_intent: null,
      params: p,
    };
    fake.sessions.set(id, { obj });
    if (idem) fake.idem.set(idem, obj);
    return send(200, obj);
  }
  let m = /^\/v1\/checkout\/sessions\/([^/]+)$/.exec(url.pathname);
  if (req.method === 'GET' && m) {
    const s = fake.sessions.get(decodeURIComponent(m[1]));
    return s ? send(200, expanded(s)) : send(404, { error: { code: 'resource_missing', message: 'No such checkout.session' } });
  }
  m = /^\/v1\/charges\/([^/]+)$/.exec(url.pathname);
  if (req.method === 'GET' && m) {
    const ch = fake.charges.get(decodeURIComponent(m[1]));
    if (!ch) return send(404, { error: { code: 'resource_missing' } });
    const s = [...fake.sessions.values()].find((x) => x.chargeId === ch.id);
    return send(200, { ...ch, payment_intent: { id: ch.payment_intent, metadata: { order_no: s?.obj.client_reference_id } } });
  }
  if (req.method === 'POST' && url.pathname === '/v1/refunds') {
    const idem = req.headers['idempotency-key'];
    if (idem && fake.idem.has(idem)) return send(200, fake.idem.get(idem));
    const p = parseForm(body);
    const ch = [...fake.charges.values()].find((c) => c.payment_intent === p.payment_intent);
    if (!ch) return send(400, { error: { code: 'resource_missing' } });
    ch.amount_refunded += Number(p.amount);
    ch.refunded = ch.amount_refunded >= ch.amount;
    const r = { id: `re_${crypto.randomBytes(8).toString('hex')}`, object: 'refund', status: 'succeeded', amount: Number(p.amount), charge: ch.id };
    fake.refunds.push({ ...r, idem });
    if (idem) fake.idem.set(idem, r);
    return send(200, r);
  }
  // The account's money (stripeBalance). fake.refuse[path]: a restricted key without that permission (Stripe's message
  // names part of the key: it must never reach staff).
  if (req.method === 'GET' && (url.pathname === '/v1/balance' || url.pathname === '/v1/payouts')) {
    if (fake.refuse[url.pathname]) return send(403, { error: { type: 'invalid_request_error', message: `The provided key '${KEY}' does not have the required permissions for this endpoint.` } });
    return send(200, url.pathname === '/v1/balance' ? fake.balance : { object: 'list', data: fake.payouts, has_more: false });
  }
  // The account's movements, newest first, two a page (stripeMoney pages through them), and when it pays out.
  if (req.method === 'GET' && url.pathname === '/v1/balance_transactions') {
    if (fake.refuse[url.pathname]) return send(403, { error: { message: `The provided key '${KEY}' does not have the required permissions for this endpoint.` } });
    const g = (k) => url.searchParams.get(k);
    let rows = (fake.txns ?? []).filter((t) => (!g('payout') || t.payout === g('payout')) && (!g('created[gte]') || t.created >= Number(g('created[gte]'))));
    if (g('starting_after')) rows = rows.slice(rows.findIndex((t) => t.id === g('starting_after')) + 1);
    return send(200, { object: 'list', data: rows.slice(0, 2), has_more: rows.length > 2 });
  }
  if (req.method === 'GET' && url.pathname === '/v1/balance_settings') return send(200, { payments: { payouts: { schedule: { interval: 'weekly', weekly_payout_days: ['monday'] } } } });
  send(404, { error: { message: 'unknown route' } });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
after(() => server.close());

/** The buyer pays on "Stripe's page": the session completes with a charge. */
function pay(sessionId, { amount, country = 'TR', livemode = false } = {}) {
  const s = fake.sessions.get(sessionId);
  const pi = `pi_${crypto.randomBytes(10).toString('hex')}`;
  const ch = { id: `ch_${crypto.randomBytes(10).toString('hex')}`, object: 'charge', amount: amount ?? s.obj.amount_total, currency: s.obj.currency, payment_intent: pi, livemode, amount_refunded: 0, refunded: false, disputed: false, payment_method_details: { type: 'card', card: { country } } };
  fake.charges.set(ch.id, ch);
  Object.assign(s.obj, { status: 'complete', payment_status: 'paid', payment_intent: pi, livemode, amount_total: amount ?? s.obj.amount_total });
  s.chargeId = ch.id;
  s.piStatus = 'succeeded';
  return { pi, ch };
}

const h = startApi({ STRIPE_SECRET_KEY: KEY, STRIPE_WEBHOOK_SECRET: WHSEC, STRIPE_API_BASE: `http://127.0.0.1:${server.address().port}`, STORE_RECONCILE_MS: '0', STORE_SETTINGS_CACHE_MS: '0', RATE_STORE_ORDERS: '1000', RATE_STORE_LOGIN: '1000' });
const q = (s, p) => h.sql.query(s, p);

const sign = (raw, t = Math.floor(Date.now() / 1000), secret = WHSEC) => `t=${t},v1=${crypto.createHmac('sha256', secret).update(`${t}.${raw}`).digest('hex')}`;

/** A Stripe event as Stripe signs it, sent to the API's webhook. */
async function hook(type, object, { id = `evt_${crypto.randomBytes(10).toString('hex')}`, t, secret, sig } = {}) {
  const raw = JSON.stringify({ id, object: 'event', type, created: Math.floor(Date.now() / 1000), livemode: false, data: { object } });
  const r = await fetch(`${h.base}/api/store/webhook/stripe`, { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': sig ?? sign(raw, t, secret) }, body: raw });
  return [r.status, await r.json(), id];
}

/** Opens an order; returns it with its session id. */
async function stripeOrder(cookie, b, code = '500') {
  const [st, j] = await storeCall(h, 'POST', '/api/store/orders', orderBody(await pkg(h, code), b), cookie);
  assert.equal(st, 200, j.error);
  return { ...j, sessionId: j.checkoutUrl.split('/').pop() };
}

let admin;
let n = 0;

/** A new buyer signed in (each has its own few open orders). */
async function fresh() {
  const b = await buyer(h, `Stripe Alıcı ${++n}`);
  return { b, c: await login(h, b) };
}

describe('Stripe: yardımcılar', () => {
  test('form kodlaması iç içe alanları Stripe gibi yazar', () => {
    assert.equal(decodeURIComponent(formOf({ a: 1, b: { c: 'x' }, d: [{ e: 2 }], f: ['card'], g: undefined }).toString()), 'a=1&b[c]=x&d[0][e]=2&f[0]=card');
  });

  test('imza: doğru, yanlış, eski, birden çok v1', () => {
    const raw = '{"id":"evt_1"}';
    const t = Math.floor(Date.now() / 1000);
    assert.equal(verifySignature(raw, sign(raw, t), WHSEC), t);
    assert.throws(() => verifySignature(raw, sign(raw, t, 'whsec_other'), WHSEC), /İmza tutmuyor/);
    assert.throws(() => verifySignature(raw, '', WHSEC), /İmza yok/);
    assert.throws(() => verifySignature(raw, sign(raw, t - 301), WHSEC), (e) => e.code === 'stale');
    // Stripe sends one v1 per active secret while a secret is being rolled.
    const two = `t=${t},v1=${'0'.repeat(64)},${sign(raw, t).split(',')[1]}`;
    assert.equal(verifySignature(raw, two, WHSEC), t);
    assert.throws(() => verifySignature(raw, sign(raw, t), ''), (e) => e.code === 'not_configured');
  });

  test('oturumun durumu: ödenmiş, iade, itiraz, süresi dolmuş, açık', () => {
    const s = { id: 'cs_1', client_reference_id: 'SC-ABCDEFGHIJ', amount_total: 10000, currency: 'try', livemode: false, status: 'complete', payment_status: 'paid' };
    const charge = (x) => ({ id: 'pi_1', status: 'succeeded', latest_charge: { amount: 10000, amount_refunded: 0, disputed: false, payment_method_details: { card: { country: 'tr' } }, ...x } });
    assert.deepEqual(eventOfSession({ ...s, payment_intent: charge() }), { status: 'paid', orderRef: 'SC-ABCDEFGHIJ', paymentId: 'pi_1', amountKurus: 10000, currency: 'TRY', sandbox: true, cardCountry: 'TR' });
    assert.equal(eventOfSession({ ...s, payment_intent: charge({ amount_refunded: 4000 }) }).refundKurus, 4000);
    assert.equal(eventOfSession({ ...s, payment_intent: charge({ disputed: true }) }).status, 'chargeback');
    assert.equal(eventOfSession({ ...s, status: 'expired', payment_status: 'unpaid', payment_intent: null }).status, 'expired');
    assert.equal(eventOfSession({ ...s, status: 'open', payment_status: 'unpaid', payment_intent: null }).status, 'pending');
    assert.equal(eventOfSession({ ...s, payment_status: 'no_payment_required', payment_intent: null }).status, 'failed');
    assert.equal(eventOfSession({ ...s, livemode: true, payment_intent: charge() }).sandbox, false);
  });
});

describe('Stripe: ödeme', () => {
  let ada;
  let cookie;

  test('panelde Stripe test modu görünür; mağaza Stripe ile açılır', async () => {
    admin = await staffOf(h);
    const [, view] = await h.call('GET', '/api/admin/store/settings', null, admin.session);
    const st = view.providers.find((x) => x.name === 'stripe');
    assert.deepEqual([st.label, st.sandbox, st.configured, st.usable], ['Stripe (test modu)', true, true, true]);
    await setStore(h, admin, { enabled: true, provider: 'stripe', risk: { holdScore: 500, blockScore: 600 } });
    const [, cat] = await storeCall(h, 'GET', '/api/store/catalog');
    assert.deepEqual([cat.store.open, cat.store.sandbox, cat.store.provider], [true, true, 'Stripe (test modu)']);
    ada = await buyer(h, 'Stripe Alıcı');
    cookie = await login(h, ada);
  });

  test('sipariş Stripe Checkout oturumu açar: sunucunun fiyatı, TL, yalnız kart, her ödemede 3D Secure', async () => {
    const o = await stripeOrder(cookie, ada);
    assert.match(o.checkoutUrl, /^https:\/\/checkout\.stripe\.com\/c\/pay\/cs_test_/);
    const req = fake.requests.findLast((r) => r.path === '/v1/checkout/sessions' && r.method === 'POST');
    assert.equal(req.idem, `checkout:${o.order.no}`);
    const p = req.body;
    assert.equal(p.mode, 'payment');
    assert.deepEqual(p.line_items[0].price_data.unit_amount, '10000');
    assert.equal(p.line_items[0].price_data.currency, 'try');
    assert.equal(p.line_items[0].price_data.product_data.name, '500 jeton');
    assert.deepEqual(p.allowed_payment_method_types, ['card']);
    assert.equal(p.managed_payments.enabled, 'false');
    // Every call names the API version, whatever the account's default is.
    assert.ok(fake.requests.length > 0 && fake.requests.every((r) => r.version === '2026-11-18.endive'), 'stripe-version on every call');
    assert.equal(p.payment_method_options.card.request_three_d_secure, 'any');
    assert.equal(p.client_reference_id, o.order.no);
    assert.equal(p.payment_intent_data.metadata.order_no, o.order.no);
    assert.equal(p.locale, 'tr');
    assert.match(p.success_url, new RegExp(`/store/order/${o.order.no}$`));
    // At least Stripe's 30 minutes, though the store's own order time is 30.
    const created = new Date((await q('SELECT created_at FROM store_orders WHERE order_no = $1', [o.order.no])).rows[0].created_at).getTime() / 1000;
    assert.ok(Number(p.expires_at) - created >= 31 * 60 - 1, p.expires_at);
    const row = (await q('SELECT status, provider, provider_ref, sandbox FROM store_orders WHERE order_no = $1', [o.order.no])).rows[0];
    assert.deepEqual(row, { status: 'pending', provider: 'stripe', provider_ref: o.sessionId, sandbox: true });
  });

  test('ödendi bildirimi bir kez yükler; aynı bildirim 20 kez gelse de tek yükleme', async () => {
    const o = await stripeOrder(cookie, ada);
    // The browser on the success page credits nothing.
    assert.equal((await orderNow(h, cookie, o.order.no)).status, 'pending');
    const { pi } = pay(o.sessionId);
    const id = 'evt_same_paid_1';
    const rs = await Promise.all(Array.from({ length: 20 }, () => hook('checkout.session.completed', { id: o.sessionId, object: 'checkout.session' }, { id })));
    assert.ok(rs.every(([st]) => st === 200), JSON.stringify(rs.map((r) => r[0])));
    const x = (await q('SELECT status, payment_id, paid_kurus FROM store_orders WHERE order_no = $1', [o.order.no])).rows[0];
    assert.deepEqual(x, { status: 'credited', payment_id: pi, paid_kurus: '10000' });
    assert.equal(await coinsOf(h, ada.user.id), 500);
    // A new event about the same session (Stripe renumbering): still one crediting.
    await hook('checkout.session.async_payment_succeeded', { id: o.sessionId });
    assert.equal(await coinsOf(h, ada.user.id), 500);
    assert.equal(Number((await q("SELECT count(*) FROM purchases WHERE user_id = $1 AND platform = 'web'", [ada.user.id])).rows[0].count), 1);
  });

  test('imzasız, yanlış imzalı, eski bildirim reddedilir ve kaydedilir', async () => {
    const o = await stripeOrder(cookie, ada);
    pay(o.sessionId);
    const before = await coinsOf(h, ada.user.id);
    assert.equal((await hook('checkout.session.completed', { id: o.sessionId }, { sig: '' }))[0], 401);
    assert.equal((await hook('checkout.session.completed', { id: o.sessionId }, { secret: 'whsec_wrong' }))[0], 401);
    assert.equal((await hook('checkout.session.completed', { id: o.sessionId }, { t: Math.floor(Date.now() / 1000) - 600 }))[0], 401);
    assert.equal(await coinsOf(h, ada.user.id), before);
    const r = (await q("SELECT count(*) FROM store_webhook_events WHERE provider = 'stripe' AND outcome = 'rejected'")).rows[0];
    assert.ok(Number(r.count) >= 3);
  });

  test('bildirimin içindekine değil Stripe’ın kendisine bakılır: ödenmemiş oturum için "ödendi" sahte olayı bir şey yüklemez', async () => {
    const o = await stripeOrder(cookie, ada);
    const before = await coinsOf(h, ada.user.id);
    // The event's own copy says paid; Stripe, asked again, says open and unpaid.
    const [st, j] = await hook('checkout.session.completed', { id: o.sessionId, payment_status: 'paid', amount_total: 10000 });
    assert.equal(st, 200);
    assert.deepEqual(j.results, ['already']);
    assert.equal(await coinsOf(h, ada.user.id), before);
    assert.equal((await q('SELECT status FROM store_orders WHERE order_no = $1', [o.order.no])).rows[0].status, 'pending');
  });

  test('farklı tutar, gerçek para (livemode) ya da izinsiz kart ülkesi: para alınır, jeton bekletilir', async () => {
    const cases = [
      [{ amount: 9999 }, 'amount_mismatch'],
      [{ livemode: true }, 'sandbox_mismatch'],
      [{ country: 'US' }, 'country'],
    ];
    for (const [opts, why] of cases) {
      const { b, c } = await fresh();
      const o = await stripeOrder(c, b);
      pay(o.sessionId, opts);
      assert.equal((await hook('checkout.session.completed', { id: o.sessionId }))[0], 200);
      const x = (await q('SELECT status, hold_reason FROM store_orders WHERE order_no = $1', [o.order.no])).rows[0];
      assert.deepEqual(x, { status: 'held', hold_reason: why });
      assert.equal(await coinsOf(h, b.user.id), 0);
    }
  });

  test('bildirim hiç gelmezse dönüş sayfası Stripe’a sorar ve yükler', async () => {
    const b = await buyer(h, 'Bildirimsiz Alıcı');
    const c = await login(h, b);
    const o = await stripeOrder(c, b);
    pay(o.sessionId);
    const x = await until(async () => {
      const r = await orderNow(h, c, o.order.no);
      return r.status === 'credited' ? r : null;
    }, 15_000);
    assert.equal(x.status, 'credited');
    assert.equal(await coinsOf(h, b.user.id), 500);
  });

  test('bildirim kendi kaydımızdan önce gelirse hata döner (Stripe tekrar gönderir), sonra yüklenir', async () => {
    const b = await buyer(h, 'Erken Bildirim');
    const c = await login(h, b);
    const o = await stripeOrder(c, b);
    pay(o.sessionId);
    // As if our save of the session id hadn't happened yet.
    await q('UPDATE store_orders SET provider_ref = NULL WHERE order_no = $1', [o.order.no]);
    const id = 'evt_early_1';
    assert.equal((await hook('checkout.session.completed', { id: o.sessionId }, { id }))[0], 500);
    assert.equal(await coinsOf(h, b.user.id), 0);
    await q('UPDATE store_orders SET provider_ref = $2 WHERE order_no = $1', [o.order.no, o.sessionId]);
    assert.equal((await hook('checkout.session.completed', { id: o.sessionId }, { id }))[0], 200);
    assert.equal(await coinsOf(h, b.user.id), 500);
  });

  test('süresi dolan oturum siparişi kapatır', async () => {
    const { b, c } = await fresh();
    const o = await stripeOrder(c, b);
    Object.assign(fake.sessions.get(o.sessionId).obj, { status: 'expired' });
    assert.equal((await hook('checkout.session.expired', { id: o.sessionId }))[0], 200);
    assert.equal((await q('SELECT status FROM store_orders WHERE order_no = $1', [o.order.no])).rows[0].status, 'expired');
  });

  test('Stripe panelinden yapılan iade (charge.refunded) jetonları geri alır; kısmi iade incelemeye düşer', async () => {
    const b = await buyer(h, 'İade Stripe');
    const c = await login(h, b);
    const o = await stripeOrder(c, b);
    const { ch } = pay(o.sessionId);
    await hook('checkout.session.completed', { id: o.sessionId });
    assert.equal(await coinsOf(h, b.user.id), 500);
    // Partial: nothing taken back on its own.
    ch.amount_refunded = 4000;
    await hook('charge.refunded', { id: ch.id, object: 'charge' });
    assert.equal(await coinsOf(h, b.user.id), 500);
    assert.equal((await q("SELECT count(*) FROM store_reviews v JOIN store_orders o ON o.id = v.order_id WHERE o.order_no = $1 AND v.kind = 'mismatch'", [o.order.no])).rows[0].count, '1');
    // Then the rest: the whole amount back, the coins too.
    ch.amount_refunded = 10000;
    await hook('charge.refunded', { id: ch.id, object: 'charge' });
    assert.equal((await q('SELECT status FROM store_orders WHERE order_no = $1', [o.order.no])).rows[0].status, 'refunded');
    assert.equal(await coinsOf(h, b.user.id), 0);
  });

  test('itiraz (charge.dispute.created) ters ibraz olarak işlenir', async () => {
    const b = await buyer(h, 'İtiraz Stripe');
    const c = await login(h, b);
    const o = await stripeOrder(c, b);
    const { ch, pi } = pay(o.sessionId);
    await hook('checkout.session.completed', { id: o.sessionId });
    assert.equal(await coinsOf(h, b.user.id), 500);
    ch.disputed = true;
    await hook('charge.dispute.created', { id: 'dp_1', object: 'dispute', charge: ch.id, payment_intent: pi });
    assert.equal((await q('SELECT status FROM store_orders WHERE order_no = $1', [o.order.no])).rows[0].status, 'chargeback');
    assert.equal(await coinsOf(h, b.user.id), 0);
  });

  test('yönetimden iade: Stripe’a tek iade isteği (aynı anahtar), jetonlar geri alınır', async () => {
    const b = await buyer(h, 'Panel İade Stripe');
    const c = await login(h, b);
    const o = await stripeOrder(c, b);
    const { pi } = pay(o.sessionId);
    await hook('checkout.session.completed', { id: o.sessionId });
    const [s1, j1] = await h.call('POST', '/api/admin/store/actions/request', { orderNo: o.order.no, kind: 'refund', reason: 'Müşteri iade istedi' }, admin.session);
    assert.equal(s1, 200, j1.error);
    const second = await staffOf(h, 'İkinci Yönetici');
    const [s2, j2] = await h.call('POST', '/api/admin/store/actions/decide', { id: Number(j1.action.id), approve: true }, second.session);
    assert.equal(s2, 200, j2.error);
    assert.equal(j2.action.status, 'done', JSON.stringify(j2.action.result));
    const rf = fake.refunds.filter((r) => fake.charges.get(r.charge)?.payment_intent === pi);
    assert.equal(rf.length, 1);
    const id = Number((await q('SELECT id FROM store_orders WHERE order_no = $1', [o.order.no])).rows[0].id);
    assert.equal(rf[0].idem, `refund:${id}`);
    assert.equal((await q('SELECT status FROM store_orders WHERE order_no = $1', [o.order.no])).rows[0].status, 'refunded');
    assert.equal(await coinsOf(h, b.user.id), 0);
  });

  test('Stripe’a ulaşılamazsa sipariş açılmaz, hiçbir şey yüklenmez; anahtar hiçbir cevapta görünmez', async () => {
    const { b, c } = await fresh();
    fake.down = true;
    try {
      const [st, j] = await storeCall(h, 'POST', '/api/store/orders', orderBody(await pkg(h, '500'), b), c);
      assert.deepEqual([st, j.code], [502, 'checkout_failed']);
      assert.ok(!JSON.stringify(j).includes(KEY));
    } finally {
      fake.down = false;
    }
    const [, view] = await h.call('GET', '/api/admin/store/settings', null, admin.session);
    assert.ok(!JSON.stringify(view).includes(KEY) && !JSON.stringify(view).includes(WHSEC));
  });
  test('Stripe bakiyesi: kullanılabilir, yolda, sonraki ve son ödeme; saklanır; izin yoksa anlaşılır hata, anahtar hiç görünmez', async () => {
    fake.balance = { object: 'balance', livemode: false, available: [{ amount: 1_234_550, currency: 'try' }], pending: [{ amount: 99_900, currency: 'try' }] };
    // Newest first, as Stripe lists them: of the two on their way, the older (in_transit) arrives next.
    fake.payouts = [
      { id: 'po_3', object: 'payout', amount: 50_000, currency: 'try', arrival_date: 1_766_361_600, status: 'pending' },
      { id: 'po_2', object: 'payout', amount: 70_000, currency: 'try', arrival_date: 1_766_275_200, status: 'in_transit' },
      { id: 'po_1', object: 'payout', amount: 80_000, currency: 'try', arrival_date: 1_766_016_000, status: 'paid' },
    ];
    const ask = (fresh = true) => h.call('GET', `/api/admin/store/stripe-balance${fresh ? '?fresh=1' : ''}`, null, admin.session);
    let [st, j] = await ask();
    assert.equal(st, 200, j.error);
    assert.deepEqual(
      { configured: j.configured, mode: j.mode, available: j.available, pending: j.pending, next: j.nextPayout, last: j.lastPayout, payoutsError: j.payoutsError },
      {
        configured: true,
        mode: 'test',
        available: [{ currency: 'TRY', amountMinor: 1_234_550 }],
        pending: [{ currency: 'TRY', amountMinor: 99_900 }],
        next: { amountMinor: 70_000, currency: 'TRY', arrivalDate: new Date(1_766_275_200_000).toISOString(), status: 'in_transit' },
        last: { amountMinor: 80_000, currency: 'TRY', arrivalDate: new Date(1_766_016_000_000).toISOString(), status: 'paid' },
        payoutsError: null,
      },
    );
    assert.ok(j.fetchedAt);
    // Kept: the next look doesn't ask Stripe again.
    const asked = () => fake.requests.filter((r) => r.path === '/v1/balance').length;
    const n0 = asked();
    [st, j] = await ask(false);
    assert.equal(st, 200);
    assert.equal(asked(), n0);
    assert.equal(j.available[0].amountMinor, 1_234_550);
    // A key without the balance permission: words staff can act on, nothing of the key.
    fake.refuse['/v1/balance'] = true;
    try {
      [st, j] = await ask();
      assert.equal(st, 200);
      assert.match(j.error, /bakiye okuma izni yok/);
      assert.ok(!JSON.stringify(j).includes(KEY.slice(-8)));
    } finally {
      delete fake.refuse['/v1/balance'];
    }
    // Without the payouts permission the balance still comes.
    fake.refuse['/v1/payouts'] = true;
    try {
      [st, j] = await ask();
      assert.equal(j.available[0].amountMinor, 1_234_550);
      assert.equal(j.nextPayout, null);
      assert.match(j.payoutsError, /ödemeler okuma izni yok/);
      assert.ok(!JSON.stringify(j).includes(KEY.slice(-8)));
    } finally {
      delete fake.refuse['/v1/payouts'];
    }
    // Staff only.
    const plain = await h.account('Sıradan Kişi', 'user');
    [st] = await h.call('GET', '/api/admin/store/stripe-balance', null, plain.session);
    assert.equal(st, 403);
  });

  test('Stripe aktarımları: her birinin içindeki satış, iade ve kesinti; gerçek kesinti siparişin satın almasına TL olarak bağlanır', async () => {
    const { b, c } = await fresh();
    const o = await stripeOrder(c, b);
    const { pi, ch } = pay(o.sessionId);
    const [hs] = await hook('checkout.session.completed', fake.sessions.get(o.sessionId).obj);
    assert.equal(hs, 200);
    const [row] = (await q('SELECT purchase_id, price_kurus FROM store_orders WHERE payment_id = $1', [pi])).rows;
    assert.ok(row.purchase_id, 'sipariş yüklendi');
    const price = Number(row.price_kurus);
    const at = 1_798_000_000;
    const src = { ...ch, metadata: { order_no: o.order?.orderNo ?? fake.sessions.get(o.sessionId).obj.client_reference_id } };
    fake.txns = [
      { id: 'txn_po', type: 'payout', amount: -300, fee: 0, currency: 'gbp', created: at + 90, payout: 'po_g', source: 'po_g' },
      { id: 'txn_dis', type: 'adjustment', reporting_category: 'dispute', amount: -100, fee: 20, currency: 'gbp', created: at + 60, payout: 'po_g', source: null },
      { id: 'txn_ref', type: 'refund', amount: -50, fee: 0, currency: 'gbp', created: at + 50, payout: 'po_g', source: { object: 'refund' } },
      { id: 'txn_radar', type: 'stripe_fee', amount: -10, fee: 0, currency: 'gbp', created: at + 40, payout: 'po_g', source: null },
      { id: 'txn_other', type: 'charge', amount: 200, fee: 12, currency: 'gbp', exchange_rate: 0.02, created: at + 20, payout: 'po_g', source: { object: 'charge', amount: 10_000, currency: 'try', metadata: {} } },
      { id: 'txn_ch', type: 'charge', amount: 302, fee: 10, currency: 'gbp', exchange_rate: 0.02, created: at, payout: 'po_g', source: src },
    ];
    fake.payouts = [
      { id: 'po_bad', object: 'payout', amount: 90, currency: 'gbp', created: at + 200, arrival_date: at + 300, status: 'failed', failure_code: 'account_closed' },
      { id: 'po_g', object: 'payout', amount: 300, currency: 'gbp', created: at + 90, arrival_date: at + 90, status: 'paid' },
    ];
    const ask = (since = at - 100) => h.call('GET', `/api/admin/store/stripe-money?since=${encodeURIComponent(new Date(since * 1000).toISOString())}`, null, admin.session);
    let [st, j] = await ask();
    assert.equal(st, 200, j.error);
    assert.equal(j.mode, 'test');
    assert.deepEqual(j.schedule, { interval: 'weekly', days: ['monday'] });
    assert.deepEqual(j.payouts[1], {
      id: 'po_g', amountMinor: 300, currency: 'GBP', createdAt: new Date((at + 90) * 1000).toISOString(), arrivalDate: new Date((at + 90) * 1000).toISOString(), status: 'paid', failure: null,
      parts: { sales: 2, salesMinor: 502, refunds: 1, refundsMinor: 50, feesMinor: 52, otherMinor: -100 },
    });
    const p = j.payouts[1];
    assert.equal(p.parts.salesMinor - p.parts.refundsMinor - p.parts.feesMinor + p.parts.otherMinor, p.amountMinor, 'parçalar aktarımı tutar');
    assert.deepEqual([j.payouts[0].status, j.payouts[0].failure], ['failed', 'account_closed']);
    // Fees in kuruş: a sale's as its share of the price paid, the others at the nearest sale's rate (0.02 GBP a lira).
    const by = Object.fromEntries(j.fees.map((x) => [x.id, x]));
    assert.deepEqual(Object.keys(by).sort(), ['txn_ch', 'txn_dis', 'txn_radar'], 'siparişi olmayan ödeme ve kesintisiz hareket yok');
    assert.deepEqual(by.txn_ch, { id: 'txn_ch', purchase: `purchase-${row.purchase_id}`, feeKurus: Math.round((price * 10) / 302), at: new Date(at * 1000).toISOString() });
    assert.deepEqual([by.txn_radar.purchase, by.txn_radar.feeKurus, by.txn_dis.feeKurus], [null, 500, 1000]);
    // Only what is asked for.
    [, j] = await ask(at + 30);
    assert.deepEqual(j.fees.map((x) => x.id).sort(), ['txn_dis', 'txn_radar']);
    assert.equal(j.fees[0].feeKurus, null, 'kuru bilinmeyen kesinti tutarsız gelir, uydurulmaz');
    [st] = await h.call('GET', '/api/admin/store/stripe-money?since=dun', null, admin.session);
    assert.equal(st, 400);
    // A key without the permission: words staff can act on, nothing of the key.
    fake.refuse['/v1/payouts'] = true;
    try {
      [st, j] = await ask();
      assert.equal(st, 200);
      assert.match(j.error, /ödemeler okuma izni yok/);
      assert.ok(!JSON.stringify(j).includes(KEY.slice(-8)));
    } finally {
      delete fake.refuse['/v1/payouts'];
    }
    const plain = await h.account('Sıradan İki', 'user');
    [st] = await h.call('GET', '/api/admin/store/stripe-money', null, plain.session);
    assert.equal(st, 403);
  });
});
