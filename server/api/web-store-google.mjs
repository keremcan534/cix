// Google Play's billing choice program (Türkiye from 31 Dec 2026, docs/WEB_MAGAZA.md §Uygulamadan): every purchase
// made in a store session the Android app opened through Play (web-store-app.mjs) is reported to Google within 24
// hours, with the external transaction token Play gave the app, and so is its refund. Google bills its fee on these
// reports. The Play Developer API's externaltransactions, with the same service account as the purchase checks
// (purchases.mjs GOOGLE_SERVICE_ACCOUNT).
//
// The store's reconcile round (web-store.mjs) calls reportExternalRound every minute; a credit also asks for one at
// once. Each order is tried up to 30 times (a Google error stays on the order, ext_error, for the panel); Google's
// "already exists" counts as reported, so two rounds at once never report twice. Test (sandbox) orders are never
// reported. The amount is the order's price as paid, split into the price before tax and the tax (KDV,
// GOOGLE_EXTERNAL_VAT_PCT, default 20).
import { db, env } from './core.mjs';
import { googleAccessToken, googleAppUrl } from './purchases.mjs';

const TRIES = 30;
const VAT_PCT = Number(env.GOOGLE_EXTERNAL_VAT_PCT ?? 20);

/** Whether this server can report to Google (the Play service account is set). */
export const googleReportsOn = () => !!env.GOOGLE_SERVICE_ACCOUNT;

/** An amount in kuruş as Google writes money: micros of the currency, as a string. */
const micros = (kurus) => String(BigInt(Math.round(Number(kurus))) * 10_000n);

/** The order's paid amount split into the price before tax and the tax, in kuruş. */
export function taxSplit(grossKurus, vatPct = VAT_PCT) {
  const gross = Math.round(Number(grossKurus));
  const pre = vatPct > 0 ? Math.round((gross * 100) / (100 + vatPct)) : gross;
  return { pre, tax: gross - pre };
}

/** Google's body for one credited order (ExternalTransaction, a one-time purchase). */
export function externalTransactionOf(o, vatPct = VAT_PCT) {
  const currency = o.paid_currency ?? o.currency;
  const { pre, tax } = taxSplit(o.paid_kurus ?? o.price_kurus, vatPct);
  return {
    originalPreTaxAmount: { priceMicros: micros(pre), currency },
    originalTaxAmount: { priceMicros: micros(tax), currency },
    transactionTime: new Date(o.credited_at).toISOString(),
    oneTimeTransaction: { externalTransactionToken: o.ext_token },
    userTaxAddress: { regionCode: 'TR' },
  };
}

async function call(path, body) {
  const res = await fetch(`${googleAppUrl()}/externalTransactions${path}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${await googleAccessToken()}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const j = await res.json().catch(() => ({}));
  // Reported before (a round that ran twice, an answer lost on the way): it is there, which is all that counts.
  if (res.ok || res.status === 409 || j?.error?.status === 'ALREADY_EXISTS') return;
  throw new Error(`google ${res.status} ${String(j?.error?.message ?? '').slice(0, 300)}`);
}

let running = false;
/**
 * Reports what is due: credited orders with a token not reported yet, and refunds of reported ones. Returns how many
 * went through and failed. Never throws.
 */
export async function reportExternalRound() {
  if (!googleReportsOn() || running) return { reported: 0, refunds: 0, failed: 0 };
  running = true;
  const out = { reported: 0, refunds: 0, failed: 0 };
  try {
    const due = (
      await db.query(
        `SELECT * FROM store_orders
          WHERE ext_token IS NOT NULL AND NOT sandbox AND credited_at IS NOT NULL AND ext_tries < $1
            AND (ext_reported_at IS NULL OR (status IN ('refunded', 'chargeback') AND ext_refund_reported_at IS NULL))
          ORDER BY credited_at LIMIT 50`,
        [TRIES],
      )
    ).rows;
    for (const o of due) {
      await db.query('UPDATE store_orders SET ext_tries = ext_tries + 1 WHERE id = $1', [o.id]);
      try {
        if (!o.ext_reported_at) {
          await call(`?externalTransactionId=${encodeURIComponent(o.order_no)}`, externalTransactionOf(o));
          await db.query('UPDATE store_orders SET ext_reported_at = now(), ext_error = NULL WHERE id = $1', [o.id]);
          out.reported += 1;
          // A refund already there goes in the next round, after the purchase it takes back.
          continue;
        }
        const refundTime = new Date(o.closed_at ?? o.updated_at ?? Date.now()).toISOString();
        const paid = Number(o.paid_kurus ?? o.price_kurus);
        const part = o.refund_kurus !== null && o.refund_kurus !== undefined && Number(o.refund_kurus) < paid;
        await call(
          `/${encodeURIComponent(o.order_no)}:refund`,
          part
            ? { refundTime, partialRefund: { refundId: `${o.order_no}-r`, refundPreTaxAmount: { priceMicros: micros(taxSplit(o.refund_kurus).pre), currency: o.paid_currency ?? o.currency } } }
            : { refundTime, fullRefund: {} },
        );
        await db.query('UPDATE store_orders SET ext_refund_reported_at = now(), ext_error = NULL WHERE id = $1', [o.id]);
        out.refunds += 1;
      } catch (e) {
        out.failed += 1;
        await db.query('UPDATE store_orders SET ext_error = $2 WHERE id = $1', [o.id, String(e?.message ?? e).slice(0, 500)]).catch(() => {});
      }
    }
  } catch (e) {
    console.error('google external report', e?.message ?? e);
  } finally {
    running = false;
  }
  return out;
}

/** The panel's figures (Coins Bank › Ayarlar): reported, waiting and failing orders of the last 30 days. */
export async function externalFigures() {
  const r = (
    await db.query(
      `SELECT count(*) FILTER (WHERE ext_reported_at IS NOT NULL) AS reported,
              count(*) FILTER (WHERE ext_reported_at IS NULL AND ext_error IS NULL) AS waiting,
              count(*) FILTER (WHERE ext_reported_at IS NULL AND ext_error IS NOT NULL) AS failing
         FROM store_orders WHERE ext_token IS NOT NULL AND NOT sandbox AND credited_at > now() - interval '30 days'`,
    )
  ).rows[0];
  return { on: googleReportsOn(), reported: Number(r.reported), waiting: Number(r.waiting), failing: Number(r.failing) };
}
