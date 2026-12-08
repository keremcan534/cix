// MockPaymentProvider: a stand-in payment provider for test servers and the tests, never for real money. It keeps
// what a real provider keeps on its own servers in store_mock_payments, shows its own "payment page"
// (web-store-pages.mjs /store/mock-checkout/<id>, no card fields), and sends signed webhooks back to this API the way
// a provider's servers would: on time, late, never, or many times over.
//
// It exists only on a server that runs on play money (wallet.mjs PLAY_MONEY: ALLOW_TEST_TOPUP=1 or
// ALLOW_SANDBOX_PURCHASES=1) and STORE_MOCK isn't 0 (payments/index.mjs). Its payments are always sandbox: credited as
// play money on the 'test' channel, so they can never become a payout.
//
//   POST /api/store/mock/settle { id, outcome, webhook?, copies?, variants?, delayMs?, amountKurus?, cardCountry? }
//        outcome: paid | failed | pending | refund | chargeback
//        webhook: now (default) | late (delayMs, default 30 s) | none (only polling and reconcile find out)
//        copies:  the same event (same id) sent this many times at once (1–100): a provider's retries
//        variants: this many events with different ids for the same change (1–20): a provider that renumbers retries
//        amountKurus, cardCountry: what the "provider" says it took and the card's country (to try a mismatch)
//
// Webhook signature: header X-Mock-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>"> with
// STORE_MOCK_SECRET (a random one per process when unset). Older than WEBHOOK_TOLERANCE_S (300) is refused (replay).
import crypto from 'node:crypto';

import { db, env } from '../core.mjs';
import { WebhookError } from './provider.mjs';

const SECRET = env.STORE_MOCK_SECRET || crypto.randomBytes(32).toString('hex');
export const WEBHOOK_TOLERANCE_S = 300;
const internalBase = () => `http://127.0.0.1:${Number(env.API_PORT ?? 7890)}`;
const STATUS_OF = { pending: 'pending', paid: 'paid', failed: 'failed', refunded: 'refunded', chargeback: 'chargeback' };
const TYPE_OF = { paid: 'payment.succeeded', failed: 'payment.failed', pending: 'payment.pending', refunded: 'refund.succeeded', chargeback: 'chargeback.created' };
const STATUS_OF_TYPE = Object.fromEntries(Object.entries(TYPE_OF).map(([k, v]) => [v, k]));

/** "t=…,v1=…" for `raw` at `t` (unix seconds). Exported for the tests, which forge and replay webhooks with it. */
export const mockSignature = (raw, t = Math.floor(Date.now() / 1000), secret = SECRET) => `t=${t},v1=${crypto.createHmac('sha256', secret).update(`${t}.${raw}`).digest('hex')}`;

const eventOf = (row) => ({
  status: STATUS_OF[row.status],
  paymentId: row.id,
  orderRef: row.order_ref,
  amountKurus: Number(row.amount_kurus),
  currency: row.currency,
  ...(row.card_country && { cardCountry: row.card_country }),
  sandbox: true,
  ...(row.status === 'refunded' || row.status === 'chargeback' ? { refundKurus: Number(row.refunded_kurus) } : {}),
});

async function rowOf(order) {
  const r = await db.query('SELECT * FROM store_mock_payments WHERE id = $1', [order.provider_ref ?? '']);
  return r.rows[0] ?? null;
}

/** Posts one signed event to this API's webhook (as the provider's servers would). Never throws. */
async function post(body) {
  const raw = JSON.stringify(body);
  try {
    const r = await fetch(`${internalBase()}/api/store/webhook/mock`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-mock-signature': mockSignature(raw) },
      body: raw,
      signal: AbortSignal.timeout(15_000),
    });
    await r.arrayBuffer();
    return r.status;
  } catch (e) {
    console.error('mock webhook', e?.message ?? e);
    return 0;
  }
}

/** Sends the webhook(s) for `row`'s new status: copies of one event, and/or variants with their own ids. */
async function sendWebhooks(row, { webhook = 'now', copies = 1, variants = 1, delayMs = 30_000 } = {}) {
  if (webhook === 'none') return;
  const make = () => ({ id: `evt_${crypto.randomBytes(12).toString('hex')}`, type: TYPE_OF[row.status], created: Math.floor(Date.now() / 1000), data: eventOf(row) });
  const fire = async () => {
    const events = Array.from({ length: variants }, make);
    await Promise.all(events.flatMap((e) => Array.from({ length: copies }, () => post(e))));
  };
  if (webhook === 'late') setTimeout(fire, delayMs).unref();
  else await fire();
}

export const mockProvider = {
  name: 'mock',
  label: 'Test ödemesi (Mock)',
  sandbox: true,
  verifyOnWebhook: true,
  hosts: [],
  configured: () => true,

  async createCheckout(order, { base }) {
    const id = `mpay_${crypto.randomBytes(18).toString('base64url')}`;
    await db.query("INSERT INTO store_mock_payments (id, order_ref, amount_kurus, currency, status) VALUES ($1, $2, $3, $4, 'pending')", [id, order.order_no, order.price_kurus, order.currency]);
    return { providerRef: id, redirectUrl: `${base}/store/mock-checkout/${id}` };
  },

  async verifyPayment(order) {
    const row = await rowOf(order);
    return row ? eventOf(row) : { status: 'pending' };
  },

  async getPaymentStatus(order) {
    const row = await rowOf(order);
    return row ? eventOf(row) : { status: 'pending' };
  },

  async reconcilePayment(order) {
    const row = await rowOf(order);
    return row ? eventOf(row) : { status: 'failed' };
  },

  async handleWebhook(raw, headers) {
    const sig = String(headers['x-mock-signature'] ?? '');
    const m = /^t=(\d{1,12}),v1=([0-9a-f]{64})$/.exec(sig);
    if (!m) throw new WebhookError('İmza yok');
    const t = Number(m[1]);
    const want = crypto.createHmac('sha256', SECRET).update(`${t}.${raw}`).digest('hex');
    if (!crypto.timingSafeEqual(Buffer.from(want, 'hex'), Buffer.from(m[2], 'hex'))) throw new WebhookError('İmza tutmuyor');
    if (Math.abs(Date.now() / 1000 - t) > WEBHOOK_TOLERANCE_S) throw new WebhookError('Bildirim çok eski (tekrar gönderim)', 'stale');
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      throw new WebhookError('Geçersiz içerik', 'bad_body');
    }
    const status = STATUS_OF_TYPE[body?.type];
    if (!status || typeof body.id !== 'string') return [];
    return [{ ...body.data, status, eventId: body.id, sandbox: true, at: new Date(Number(body.created) * 1000).toISOString() }];
  },

  async refundPayment(order, { amountKurus }) {
    const r = await db.query(
      "UPDATE store_mock_payments SET status = 'refunded', refunded_kurus = $2, updated_at = now() WHERE id = $1 AND status IN ('paid', 'refunded') RETURNING *",
      [order.provider_ref ?? '', amountKurus],
    );
    if (!r.rowCount) return { status: 'failed', refundId: null, amountKurus: 0 };
    // The provider also tells us by webhook, a little later (the store handles whichever comes first).
    void sendWebhooks(r.rows[0], { webhook: 'late', delayMs: 200 });
    return { status: 'succeeded', refundId: `mref_${order.provider_ref}`, amountKurus };
  },

  /** The mock's own control (POST /api/store/mock/settle): the "provider" decides what happened to the payment. */
  async settle(id, { outcome, webhook = 'now', copies = 1, variants = 1, delayMs = 30_000, amountKurus, cardCountry }) {
    const status = { paid: 'paid', failed: 'failed', pending: 'pending', refund: 'refunded', chargeback: 'chargeback' }[outcome];
    const row = (await db.query('SELECT * FROM store_mock_payments WHERE id = $1', [id])).rows[0];
    if (!row) return null;
    const amount = amountKurus ?? Number(row.amount_kurus);
    const r = await db.query(
      `UPDATE store_mock_payments SET status = $2, amount_kurus = CASE WHEN $2 = 'paid' THEN $3 ELSE amount_kurus END,
              card_country = coalesce($4, card_country), refunded_kurus = CASE WHEN $2 IN ('refunded', 'chargeback') THEN amount_kurus ELSE refunded_kurus END,
              updated_at = now()
        WHERE id = $1 RETURNING *`,
      [id, status, amount, cardCountry ?? null],
    );
    await sendWebhooks(r.rows[0], { webhook, copies, variants, delayMs });
    return eventOf(r.rows[0]);
  },

  /** The payment as the mock's page shows it. */
  async payment(id) {
    return (await db.query('SELECT * FROM store_mock_payments WHERE id = $1', [id])).rows[0] ?? null;
  },
};
