// PaymentProvider: what the web store (web-store.mjs) asks of every payment provider, and the registry of the ones
// this server has. A provider is one module (payments/<name>.mjs) exporting an object with the fields and functions
// below; adding a real provider means writing that module and listing it in payments/index.mjs
// (docs/ODEME_SAGLAYICI_REHBERI.md). The store never sees a card: the buyer pays on the provider's own page.
//
// Money is always in minor units (kuruş: 100 = 1 TL) and ISO 4217 currency codes. A provider answers every question
// about a payment with a PaymentEvent:
//
//   { status, paymentId?, orderRef?, amountKurus?, currency?, cardCountry?, sandbox?, refundKurus?, eventId?, at? }
//
//   status       'pending' | 'paid' | 'failed' | 'expired' | 'refunded' | 'chargeback'
//   paymentId    the provider's id of the payment (unique per provider: one payment never credits two orders)
//   orderRef     our order number (SC-…), as the provider echoes it back
//   amountKurus  what the provider says it took, and currency: the store credits only when both match the order
//   cardCountry  the card's country (ISO alpha-2) when the provider says it
//   sandbox      true when this is the provider's test money (it must match the order's)
//   refundKurus  for 'refunded': how much went back (less than paid = a partial refund, left to staff)
//   eventId      for webhooks: the provider's id of this notification (a copy of it is not processed again)
//
// Functions (all async):
//   createCheckout(order, ctx)        → { providerRef, redirectUrl, expiresAt? }   ctx: { home, returnUrl, webhookUrl, lang, customer }   home: the store's page address (https://…/magaza)
//   verifyPayment(order)              → PaymentEvent   asked of the provider's server before a 'paid' webhook is believed
//   handleWebhook(rawBody, headers)   → PaymentEvent[] each with eventId; throws WebhookError for a bad signature or an old one
//   getPaymentStatus(order)           → PaymentEvent   polling (the return page, the reconcile job)
//   refundPayment(order, req)         → { status: 'succeeded' | 'pending' | 'failed', refundId, amountKurus }   req: { amountKurus, reason, idempotencyKey }
//   reconcilePayment(order)           → PaymentEvent   the provider's whole record of it, for the comparison
// Fields:
//   name             lower-case id (also in the webhook address /api/store/webhook/<name>)
//   label            what the panel and the receipt show
//   sandbox          true for test money: such a provider works only on a server that runs on play money
//   verifyOnWebhook  ask verifyPayment before crediting a 'paid' webhook (true unless the webhook is itself the
//                    provider's signed final answer and the docs say so)
//   configured()     true when its keys are set
//   hosts            the provider's payment page origins. The store sends the buyer there with a plain redirect, which
//                    the page's Content-Security-Policy doesn't limit; a provider whose page must be reached by a form
//                    POST or shown in a frame needs these added to that policy (web-store-pages.mjs) first
export const STATUSES = Object.freeze(['pending', 'paid', 'failed', 'expired', 'refunded', 'chargeback']);
export const FUNCTIONS = Object.freeze(['createCheckout', 'verifyPayment', 'handleWebhook', 'getPaymentStatus', 'refundPayment', 'reconcilePayment']);

/** A webhook refused before anything was read from it: a bad or missing signature, or one too old (a replay). */
export class WebhookError extends Error {
  constructor(message, code = 'bad_signature') {
    super(message);
    this.code = code;
  }
}

/**
 * Why provider `p` can't take payments on this server, or null when it can (payments/index.mjs: the server's own
 * playMoney and approved list). Test money only on a play-money server, where a coin is free and can never be paid
 * out; real money only on a real-money server (never sell what that server gives away) and only once the owners
 * approved the provider (STORE_PROVIDERS_APPROVED); and not switched off in the panel.
 */
export function blockedReason(p, settings, { playMoney, approved }) {
  if (!p.configured()) return 'not_configured';
  if (p.sandbox && !playMoney) return 'sandbox_on_real_server';
  if (!p.sandbox && playMoney) return 'real_on_test_server';
  if (!p.sandbox && !approved.has(p.name)) return 'not_approved';
  if ((settings.providersOff ?? []).includes(p.name)) return 'switched_off';
  return null;
}

/** Throws unless `p` has every field and function of the interface. */
export function assertProvider(p) {
  if (!p || typeof p !== 'object') throw new Error('provider: not an object');
  if (typeof p.name !== 'string' || !/^[a-z0-9_-]{1,30}$/.test(p.name)) throw new Error('provider: bad name');
  if (typeof p.label !== 'string' || !p.label) throw new Error(`provider ${p.name}: no label`);
  if (typeof p.sandbox !== 'boolean') throw new Error(`provider ${p.name}: sandbox must be true or false`);
  if (typeof p.configured !== 'function') throw new Error(`provider ${p.name}: no configured()`);
  for (const f of FUNCTIONS) if (typeof p[f] !== 'function') throw new Error(`provider ${p.name}: no ${f}()`);
  return p;
}

/**
 * A PaymentEvent as the store reads it: unknown statuses and malformed fields are dropped, so a provider module's
 * mistake can't credit anything (no status → nothing happens).
 */
export function normalizeEvent(e) {
  if (!e || typeof e !== 'object' || !STATUSES.includes(e.status)) return null;
  const str = (v, max) => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : undefined);
  const kurus = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : undefined);
  const out = { status: e.status };
  if (str(e.paymentId, 200)) out.paymentId = e.paymentId;
  if (str(e.orderRef, 40)) out.orderRef = e.orderRef;
  if (kurus(e.amountKurus) !== undefined) out.amountKurus = e.amountKurus;
  if (typeof e.currency === 'string' && /^[A-Z]{3}$/.test(e.currency)) out.currency = e.currency;
  if (typeof e.cardCountry === 'string' && /^[A-Z]{2}$/.test(e.cardCountry)) out.cardCountry = e.cardCountry;
  if (typeof e.sandbox === 'boolean') out.sandbox = e.sandbox;
  if (kurus(e.refundKurus) !== undefined) out.refundKurus = e.refundKurus;
  if (str(e.eventId, 200)) out.eventId = e.eventId;
  if (e.at !== undefined && Number.isFinite(new Date(e.at).getTime())) out.at = new Date(e.at).toISOString();
  return out;
}
