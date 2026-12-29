// Stripe as a web store payment provider (payments/provider.mjs is the interface, docs/ODEME_SAGLAYICI_REHBERI.md).
// The buyer pays on Stripe's own hosted Checkout page (a redirect; no card field ever reaches this server or our
// pages), cards only, 3D Secure asked on every payment. The order's money is the server's price in kuruş: TRY is a
// two-decimal currency at Stripe, so price_kurus is Stripe's unit_amount as it is.
//
// Keys (.env, from the GitHub secrets; never logged, never sent to a browser):
//   STRIPE_SECRET_KEY      the secret or restricted key. Its prefix decides test or real money: sk_test_ / rk_test_ is
//                          Stripe's test mode (sandbox: only on a play-money server), sk_live_ / rk_live_ real money
//                          (only on a real-money server and only once the owners wrote `stripe` into
//                          STORE_PROVIDERS_APPROVED).
//   STRIPE_WEBHOOK_SECRET  the signing secret (whsec_…) of the webhook endpoint https://<domain>/api/store/webhook/stripe
//   STRIPE_API_BASE        tests only: a fake Stripe API instead of https://api.stripe.com
//
// What Stripe says is never taken from a webhook's body alone: the session or charge is fetched again by its id
// (the newest state, so a late or repeated event can't bring back an old one), and a 'paid' is checked once more by
// the store (verifyOnWebhook). Checkout Sessions carry our order number (client_reference_id and metadata), the
// PaymentIntent too, so every event finds its order.
import crypto from 'node:crypto';

import { env } from '../core.mjs';
import { WebhookError } from './provider.mjs';

export const WEBHOOK_TOLERANCE_S = 300;
const KEY = String(env.STRIPE_SECRET_KEY ?? '').trim();
const WEBHOOK_SECRET = String(env.STRIPE_WEBHOOK_SECRET ?? '').trim();
const API = String(env.STRIPE_API_BASE || 'https://api.stripe.com').replace(/\/+$/, '');
const MODE = /^(?:sk|rk)[a-z]*_(live|test)_[A-Za-z0-9]{8,}$/.exec(KEY)?.[1] ?? null;
// The API version every call asks for, so an account's own default (newer or older) can't change what we send or
// read. 2026-11-18.endive: the version this code was tried on end to end against Stripe's test mode (16 Dec 2026).
export const STRIPE_VERSION = '2026-11-18.endive';
// Stripe: a Checkout Session lives 30 minutes to 24 hours.
const MIN_SESSION_S = 31 * 60;
const MAX_SESSION_S = 23 * 60 * 60;

/** Stripe's form encoding of nested params: a[b][0][c]=v. */
export function formOf(obj, prefix = '', out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (Array.isArray(v)) v.forEach((x, i) => (x !== null && typeof x === 'object' ? formOf(x, `${key}[${i}]`, out) : out.append(`${key}[${i}]`, String(x))));
    else if (typeof v === 'object') formOf(v, key, out);
    else out.append(key, String(v));
  }
  return out;
}

/** One call to Stripe's API. Throws on a network error or a non-2xx answer (Stripe's message, never the key). */
async function stripe(method, path, params, { idempotencyKey } = {}) {
  const body = params && method !== 'GET' ? formOf(params).toString() : undefined;
  const qs = params && method === 'GET' ? `?${formOf(params).toString()}` : '';
  const r = await fetch(`${API}${path}${qs}`, {
    method,
    headers: {
      authorization: `Bearer ${KEY}`,
      'stripe-version': STRIPE_VERSION,
      ...(body !== undefined && { 'content-type': 'application/x-www-form-urlencoded' }),
      ...(idempotencyKey && { 'idempotency-key': idempotencyKey }),
    },
    body,
    signal: AbortSignal.timeout(20_000),
  });
  const text = await r.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // Not JSON: an error page on the way (a proxy, an outage).
  }
  if (!r.ok || !json) {
    const e = new Error(`stripe ${method} ${path.split('/').slice(0, 3).join('/')}: ${r.status} ${json?.error?.code ?? ''} ${String(json?.error?.message ?? '').slice(0, 200)}`.trim());
    e.status = r.status;
    e.stripeCode = json?.error?.code ?? null;
    throw e;
  }
  return json;
}

const idOf = (v) => (typeof v === 'string' ? v : v && typeof v === 'object' && typeof v.id === 'string' ? v.id : undefined);
const upper = (c) => (typeof c === 'string' ? c.toUpperCase() : undefined);
const orderRefOf = (o) => o?.client_reference_id ?? o?.metadata?.order_no ?? undefined;

/** The card's country and the charge's refund and dispute state, when the session's payment has a charge. */
function chargeFacts(ch) {
  if (!ch || typeof ch !== 'object') return {};
  return {
    cardCountry: upper(ch.payment_method_details?.card?.country),
    amountRefunded: Number.isSafeInteger(ch.amount_refunded) ? ch.amount_refunded : 0,
    disputed: ch.disputed === true,
  };
}

/** A Checkout Session (with payment_intent.latest_charge expanded) as a PaymentEvent. */
export function eventOfSession(s) {
  const pi = s.payment_intent && typeof s.payment_intent === 'object' ? s.payment_intent : null;
  const ch = pi?.latest_charge && typeof pi.latest_charge === 'object' ? pi.latest_charge : null;
  const f = chargeFacts(ch);
  const base = {
    orderRef: orderRefOf(s),
    paymentId: idOf(s.payment_intent),
    amountKurus: Number.isSafeInteger(s.amount_total) ? s.amount_total : undefined,
    currency: upper(s.currency),
    sandbox: s.livemode === false,
    ...(f.cardCountry && { cardCountry: f.cardCountry }),
  };
  if (s.payment_status === 'paid' || s.payment_status === 'no_payment_required') {
    // A paid session whose charge was later disputed or refunded: the newest word wins.
    if (f.disputed) return { ...base, status: 'chargeback', refundKurus: base.amountKurus };
    if (f.amountRefunded > 0) return { ...base, status: 'refunded', refundKurus: f.amountRefunded };
    // no_payment_required never happens for a priced pack; it is read as unpaid (nothing credited for free).
    return s.payment_status === 'paid' ? { ...base, status: 'paid' } : { ...base, status: 'failed' };
  }
  if (s.status === 'expired') return { ...base, status: 'expired' };
  if (s.status === 'complete') {
    // Complete but not paid: an async method still on its way, or one that failed.
    return pi?.status === 'canceled' || pi?.status === 'requires_payment_method' ? { ...base, status: 'failed' } : { ...base, status: 'pending' };
  }
  return { ...base, status: 'pending' };
}

/** A charge (refunds and disputes are about it) as a PaymentEvent, or null when it says nothing new. */
function eventOfCharge(ch, orderRef) {
  const f = chargeFacts(ch);
  const base = {
    orderRef,
    paymentId: idOf(ch.payment_intent),
    amountKurus: Number.isSafeInteger(ch.amount) ? ch.amount : undefined,
    currency: upper(ch.currency),
    sandbox: ch.livemode === false,
    ...(f.cardCountry && { cardCountry: f.cardCountry }),
  };
  if (f.disputed) return { ...base, status: 'chargeback', refundKurus: base.amountKurus };
  if (f.amountRefunded > 0) return { ...base, status: 'refunded', refundKurus: f.amountRefunded };
  return null;
}

const getSession = (id) => stripe('GET', `/v1/checkout/sessions/${encodeURIComponent(id)}`, { expand: ['payment_intent.latest_charge'] });

/** The order's Checkout Session as a PaymentEvent (the session id is the order's provider_ref). */
async function sessionEvent(order) {
  if (!order.provider_ref) return { status: 'pending' };
  return eventOfSession(await getSession(order.provider_ref));
}

/**
 * Checks a Stripe-Signature header ("t=…,v1=…[,v1=…]") on the raw body: HMAC-SHA256 of "<t>.<body>" with the
 * endpoint's secret, compared in constant time; older than 5 minutes is a replay. Throws WebhookError.
 */
export function verifySignature(raw, header, secret = WEBHOOK_SECRET, now = Date.now()) {
  if (!secret) throw new WebhookError('Webhook anahtarı tanımlı değil', 'not_configured');
  const parts = String(header ?? '')
    .split(',')
    .map((p) => p.trim().split('='));
  const t = Number(parts.find(([k]) => k === 't')?.[1]);
  const sigs = parts.filter(([k, v]) => k === 'v1' && /^[0-9a-f]{64}$/.test(v ?? '')).map(([, v]) => v);
  if (!Number.isSafeInteger(t) || !sigs.length) throw new WebhookError('İmza yok');
  const want = Buffer.from(crypto.createHmac('sha256', secret).update(`${t}.${raw}`).digest('hex'), 'hex');
  if (!sigs.some((s) => crypto.timingSafeEqual(want, Buffer.from(s, 'hex')))) throw new WebhookError('İmza tutmuyor');
  if (Math.abs(now / 1000 - t) > WEBHOOK_TOLERANCE_S) throw new WebhookError('Bildirim çok eski (tekrar gönderim)', 'stale');
  return t;
}

/**
 * The Stripe account's money, for staff (the panel's Ana panel › Stripe bakiyesi; web-store-admin.mjs): what can be
 * paid out now (available) and what is still on its way in (pending), per currency in its smallest unit (kuruş for
 * TRY), the next payout on its way to the bank and the last one that arrived. Read only: GET /v1/balance and
 * GET /v1/payouts (a restricted key needs Balance Read and Payouts Read). Without the payouts permission the balance
 * still comes, `payoutsError` says why. Null when no key is set. Errors say Stripe's status, never its message (a
 * restricted key's refusal names part of the key).
 */
export async function stripeBalance() {
  if (!MODE) return null;
  const [b, p] = await Promise.allSettled([stripe('GET', '/v1/balance'), stripe('GET', '/v1/payouts', { limit: 10 })]);
  if (b.status === 'rejected') throw stripeReadError(b.reason, 'bakiye', 'Balance');
  const sums = (list) => (Array.isArray(list) ? list : []).filter((x) => Number.isSafeInteger(x?.amount)).map((x) => ({ currency: upper(x.currency), amountMinor: x.amount }));
  const payout = (x) => (x ? { amountMinor: x.amount, currency: upper(x.currency), arrivalDate: new Date(x.arrival_date * 1000).toISOString(), status: x.status } : null);
  const list = p.status === 'fulfilled' && Array.isArray(p.value?.data) ? p.value.data : [];
  // Stripe lists payouts newest first: of those still on their way, the oldest arrives next.
  const next = list.filter((x) => x.status === 'pending' || x.status === 'in_transit').at(-1) ?? null;
  return {
    mode: MODE,
    available: sums(b.value.available),
    pending: sums(b.value.pending),
    nextPayout: payout(next),
    lastPayout: payout(list.find((x) => x.status === 'paid')),
    payoutsError: p.status === 'rejected' ? stripeReadError(p.reason, 'ödemeler', 'Payouts').message : null,
  };
}
/** Every movement of the account (GET /v1/balance_transactions) that fits `params`, newest first; at most 5.000. */
async function movements(params) {
  const out = [];
  for (let page = 0; page < 50; page++) {
    const r = await stripe('GET', '/v1/balance_transactions', { limit: 100, ...params, ...(out.length && { starting_after: out.at(-1).id }) });
    const rows = Array.isArray(r.data) ? r.data : [];
    out.push(...rows);
    if (!r.has_more || !rows.length) break;
  }
  return out;
}
const isSale = (t) => t.type === 'charge' || t.type === 'payment';
/** What Stripe kept in a movement: its fee, or all of it when the movement is itself a fee (Radar, its tax). */
const keptOf = (t) => (t.fee ?? 0) + (t.type === 'stripe_fee' || t.type === 'tax_fee' ? -t.amount : 0);

/** What a payout is made of, in its currency: sales - refunds - fees + other = the payout. */
function partsOf(rows) {
  const p = { sales: 0, salesMinor: 0, refunds: 0, refundsMinor: 0, feesMinor: 0, otherMinor: 0 };
  for (const t of rows) {
    if (t.type === 'payout') continue;
    p.feesMinor += keptOf(t);
    if (isSale(t)) (p.sales += 1), (p.salesMinor += t.amount);
    else if (t.type === 'refund' || t.type === 'payment_refund') (p.refunds += 1), (p.refundsMinor -= t.amount);
    else if (t.type !== 'stripe_fee' && t.type !== 'tax_fee') p.otherMinor += t.amount;
  }
  return p;
}
/** Parts of payouts that arrived: they don't change, so Stripe is asked for each once. */
const partsKept = new Map();

/**
 * The money Stripe sent to our bank (Wise) and what it really kept, for the panel (Nakit ve bütçe › Stripe'tan Wise'a
 * geçenler, and the Kasa's real fee). Read only. Null when no key is set.
 *   payouts   the newest 10 with what each is made of (`parts`, null when it can't be read)
 *   schedule  when Stripe sends by itself ({ interval, days }), null when the key can't read it
 *   fees      since `since`: { id, orderNo (a sale's), feeKurus, at }. A sale is paid in TRY and settled in GBP: its fee
 *             in kuruş is the same share of the price paid. A fee of no sale (Radar, a dispute) goes at the rate of the
 *             sale nearest in time; feeKurus is null when there is none to read a rate from.
 */
export async function stripeMoney(since) {
  if (!MODE) return null;
  const read = (p, what, perm) => p.catch((e) => Promise.reject(stripeReadError(e, what, perm)));
  const [list, rows, plan] = await Promise.all([
    read(stripe('GET', '/v1/payouts', { limit: 10 }), 'ödemeler', 'Payouts'),
    read(movements({ created: { gte: Math.floor(since.getTime() / 1000) }, expand: ['data.source'] }), 'bakiye', 'Balance'),
    stripe('GET', '/v1/balance_settings').catch(() => null),
  ]);
  const payouts = [];
  for (const x of Array.isArray(list.data) ? list.data : []) {
    let parts = partsKept.get(x.id) ?? null;
    if (!parts) {
      parts = await movements({ payout: x.id }).then(partsOf, () => null);
      // A payout Stripe can't break down (sent by hand) has no sales in it: shown without parts.
      if (parts && !parts.sales && !parts.feesMinor && !parts.otherMinor) parts = null;
      if (parts && x.status === 'paid') partsKept.set(x.id, parts);
    }
    const iso = (s) => new Date(s * 1000).toISOString();
    payouts.push({ id: x.id, amountMinor: x.amount, currency: upper(x.currency), createdAt: iso(x.created), arrivalDate: iso(x.arrival_date), status: x.status, failure: x.failure_code ?? null, parts });
  }
  const sales = rows.filter((t) => isSale(t) && t.exchange_rate > 0);
  const rateAt = (t) => sales.reduce((a, s) => (!a || Math.abs(s.created - t.created) < Math.abs(a.created - t.created) ? s : a), null)?.exchange_rate ?? null;
  const fees = [];
  for (const t of rows) {
    const kept = keptOf(t);
    if (!kept) continue;
    const src = t.source && typeof t.source === 'object' ? t.source : null;
    const at = new Date(t.created * 1000).toISOString();
    if (isSale(t)) {
      if (src?.metadata?.order_no && t.amount > 0 && src.currency === 'try') fees.push({ id: t.id, orderNo: src.metadata.order_no, feeKurus: Math.round((src.amount * kept) / t.amount), at });
      continue;
    }
    const rate = t.currency === 'try' ? 1 : rateAt(t);
    fees.push({ id: t.id, orderNo: null, feeKurus: rate ? Math.round(kept / rate) : null, at });
  }
  const s = plan?.payments?.payouts?.schedule;
  return { mode: MODE, payouts, schedule: s?.interval ? { interval: s.interval, days: s.weekly_payout_days ?? [] } : null, fees };
}
/** A Stripe read that failed, in words staff can act on. */
function stripeReadError(e, what, perm) {
  const st = Number(e?.status);
  const out = new Error(
    st === 401 ? 'Stripe anahtarı geçersiz' : st === 403 ? `Stripe anahtarının ${what} okuma izni yok (Stripe › Developers › API keys: ${perm} Read)` : st ? `Stripe ${what} okunamadı (${st})` : 'Stripe’a ulaşılamadı',
  );
  out.status = st || null;
  return out;
}

const SESSION_EVENTS = new Set(['checkout.session.completed', 'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed', 'checkout.session.expired']);
const CHARGE_EVENTS = new Set(['charge.refunded', 'charge.refund.updated', 'charge.dispute.created', 'charge.dispute.closed']);

export const stripeProvider = {
  name: 'stripe',
  label: MODE === 'test' ? 'Stripe (test modu)' : 'Stripe',
  // Test-mode keys are Stripe's play money: such a provider works only on a play-money server (payments/index.mjs).
  // Without a key it is listed as real money and not configured (it takes nothing either way).
  sandbox: MODE === 'test',
  verifyOnWebhook: true,
  hosts: ['https://checkout.stripe.com'],
  configured: () => MODE !== null && WEBHOOK_SECRET.startsWith('whsec_'),

  async createCheckout(order, { returnUrl, lang }) {
    // The session lives as long as the order (at least Stripe's 30 minutes), counted from the order's creation so a
    // retry sends the very same parameters with the same idempotency key.
    const created = Math.floor(new Date(order.created_at ?? Date.now()).getTime() / 1000);
    const until = Math.floor(new Date(order.expires_at).getTime() / 1000);
    const expiresAt = Math.min(Math.max(until, created + MIN_SESSION_S), created + MAX_SESSION_S);
    const coins = Number(order.coins) + Number(order.bonus_coins ?? 0);
    const en = lang === 'en';
    const s = await stripe(
      'POST',
      '/v1/checkout/sessions',
      {
        mode: 'payment',
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: String(order.currency).toLowerCase(),
              unit_amount: Number(order.price_kurus),
              product_data: { name: en ? `${coins.toLocaleString('en-US')} coins` : `${coins.toLocaleString('tr-TR')} jeton`, description: `Similar Club ${order.order_no}` },
            },
          },
        ],
        allowed_payment_method_types: ['card'],
        // Stripe's Managed Payments (Stripe as the seller of record) is on by default on new accounts and refuses
        // allowed_payment_method_types. We are the seller: our own terms, receipts and refunds, cards only.
        managed_payments: { enabled: false },
        payment_method_options: { card: { request_three_d_secure: 'any' } },
        client_reference_id: order.order_no,
        metadata: { order_no: order.order_no },
        payment_intent_data: { metadata: { order_no: order.order_no } },
        success_url: returnUrl,
        cancel_url: returnUrl,
        expires_at: expiresAt,
        locale: en ? 'en' : 'tr',
      },
      { idempotencyKey: `checkout:${order.order_no}` },
    );
    if (typeof s.id !== 'string' || typeof s.url !== 'string') throw new Error('stripe: no session');
    if (orderRefOf(s) !== order.order_no) throw new Error('stripe: session for another order');
    return { providerRef: s.id, redirectUrl: s.url, expiresAt: new Date(expiresAt * 1000).toISOString() };
  },

  async verifyPayment(order) {
    // A webhook faster than our own save of the session id: an error, so Stripe sends it again a little later.
    if (!order.provider_ref) throw new Error('stripe: order has no session yet');
    return sessionEvent(order);
  },
  getPaymentStatus: sessionEvent,

  async reconcilePayment(order) {
    if (!order.provider_ref) return { status: 'failed' };
    return sessionEvent(order);
  },

  async handleWebhook(raw, headers) {
    const t = verifySignature(raw, headers['stripe-signature']);
    let ev;
    try {
      ev = JSON.parse(raw);
    } catch {
      throw new WebhookError('Geçersiz içerik', 'bad_body');
    }
    if (typeof ev?.id !== 'string' || typeof ev?.type !== 'string') return [];
    const obj = ev.data?.object ?? {};
    const at = new Date((Number(ev.created) || t) * 1000).toISOString();
    // Each event is read again from Stripe: the object's newest state, never the event's copy of it.
    if (SESSION_EVENTS.has(ev.type)) {
      if (typeof obj.id !== 'string') return [];
      return [{ ...eventOfSession(await getSession(obj.id)), eventId: ev.id, at }];
    }
    if (CHARGE_EVENTS.has(ev.type)) {
      const chargeId = ev.type.startsWith('charge.dispute') ? idOf(obj.charge) : ev.type === 'charge.refund.updated' ? idOf(obj.charge) : obj.id;
      if (!chargeId) return [];
      const ch = await stripe('GET', `/v1/charges/${encodeURIComponent(chargeId)}`, { expand: ['payment_intent'] });
      const pi = ch.payment_intent && typeof ch.payment_intent === 'object' ? ch.payment_intent : null;
      const e = eventOfCharge({ ...ch, payment_intent: idOf(ch.payment_intent) }, pi?.metadata?.order_no ?? ch.metadata?.order_no);
      return e ? [{ ...e, eventId: ev.id, at }] : [];
    }
    return [];
  },

  async refundPayment(order, { amountKurus, reason, idempotencyKey }) {
    if (!order.payment_id) return { status: 'failed', refundId: null, amountKurus: 0 };
    const r = await stripe(
      'POST',
      '/v1/refunds',
      { payment_intent: order.payment_id, amount: amountKurus, metadata: { order_no: order.order_no, reason: String(reason ?? '').slice(0, 400) } },
      { idempotencyKey },
    );
    const status = r.status === 'succeeded' ? 'succeeded' : r.status === 'pending' || r.status === 'requires_action' ? 'pending' : 'failed';
    return { status, refundId: typeof r.id === 'string' ? r.id : null, amountKurus: Number.isSafeInteger(r.amount) ? r.amount : amountKurus };
  },
};
