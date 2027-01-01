// Store refunds that arrive on their own: Google Play's voided purchases (refunds, chargebacks, cancelled
// orders) are read with the Play Developer API (purchases.voidedpurchases.list) every GOOGLE_VOIDED_POLL_MIN
// minutes (default 60, 0 = off) once GOOGLE_SERVICE_ACCOUNT is set, and each one runs the same refund as the
// admin's button (jeton.mjs refundPurchase): coins and still-locked diamonds back, agency commission reversed.
//
//   POST /api/admin/purchases/voided-sync (admin) → { checked, refunded, unknown, failed, subscriptionsEnded }   (one round now)
//   GET  /api/admin/purchases?q=          (admin) → { purchases, googleSync }   (find one to refund by hand: purchase no,
//        store order no, account id or the 8-digit ID on the person's profile)
//
// A purchase already refunded is skipped, so reading the same voided purchase twice changes nothing. The
// cursor (store_refund_sync) is the newest voided time seen, read again with a day of overlap; Google keeps 30
// days, the first round reads them all. A voided purchase we never credited (refused, another app) is counted as unknown and left alone.
// The list includes subscriptions (type 1): a refunded or revoked Abonelik ends now, for good (vip.mjs), counted in
// `subscriptionsEnded`.
import { HttpError, PLAN_PER_CALL, UUID, auth, clientIp, db, env, readJson, sha, tx } from './core.mjs';
import { PACK_BY_PRODUCT, PACK_TL_BEFORE, VIP_SUB_BY_PRODUCT } from './catalog.mjs';
import { refundPurchase } from './jeton.mjs';
import { googleAccessToken, googleAppUrl } from './purchases.mjs';
import { endVoidedSubscription } from './vip.mjs';
import { whoIs } from './public-no.mjs';

const EVERY_MIN = Number(env.GOOGLE_VOIDED_POLL_MIN ?? 60);
/** Milliseconds between rounds, 0 when they are off; the first round runs min(this, a minute) after the start. */
export const VOIDED_ROUND_MS = EVERY_MIN > 0 ? Math.max(1_000, EVERY_MIN * 60_000) : 0;
const DAYS_BACK = 30;
/** Google refuses (400) a startTime older than 30 days as it sees the clock; an hour short of that, the first round passes. */
const OLDEST_MS = DAYS_BACK * 86_400_000 - 3_600_000;
const MAX_PAGES = 20;

/** The voided purchases since `startMs`, all pages. */
async function voidedSince(startMs) {
  const headers = { authorization: `Bearer ${await googleAccessToken()}` };
  const out = [];
  let token = '';
  for (let page = 0; page < MAX_PAGES; page++) {
    // type 1: subscriptions too. Their renewals share one purchase token, so coin packs are matched by orderId first.
    const q = new URLSearchParams({ startTime: String(startMs), endTime: String(Date.now()), maxResults: '1000', type: '1', ...(token && { token }) });
    const r = await fetch(`${googleAppUrl()}/purchases/voidedpurchases?${q}`, { headers, signal: AbortSignal.timeout(15_000) });
    if (!r.ok) {
      // Google's own reason (e.g. "startTime is too old") goes into last_error, so the panel says why.
      const why = await r.json().then((j) => j?.error?.message, () => null).catch(() => null);
      throw new Error(`google voided ${r.status}${typeof why === 'string' && why ? `: ${why.slice(0, 200)}` : ''}`);
    }
    const j = await r.json();
    out.push(...(j.voidedPurchases ?? []));
    token = j.tokenPagination?.nextPageToken ?? '';
    if (!token) break;
  }
  return out;
}

let running = false;

/** A refund, or a chargeback: Google's voidedReason 7 (the buyer's bank took the payment back). */
const kindOf = (v) => (Number(v.voidedReason) === 7 ? 'chargeback' : 'refund');

/** One round: refunds every voided Google Play purchase we credited and haven't refunded yet. */
export async function syncVoidedOnce() {
  if (!env.GOOGLE_SERVICE_ACCOUNT) throw new HttpError(503, 'Google Play ödemesi henüz ayarlı değil');
  if (running) throw new HttpError(409, 'İade kontrolü zaten çalışıyor');
  running = true;
  try {
    await db.query("INSERT INTO store_refund_sync (store) VALUES ('google') ON CONFLICT DO NOTHING");
    const cursor = Number((await db.query("SELECT cursor_ms FROM store_refund_sync WHERE store = 'google'")).rows[0].cursor_ms);
    // A day of overlap: Google can list a void a little after its time. Reading one twice is harmless.
    const start = Math.max(cursor - 86_400_000, Date.now() - OLDEST_MS);
    const list = await voidedSince(start);
    let refunded = 0;
    let unknown = 0;
    let subscriptionsEnded = 0;
    let newest = cursor;
    let failedAt = Infinity; // the oldest void that failed: the cursor stays behind it, so the next round tries it again
    let failed = 0;
    let lastError = null;
    for (const v of list) {
      const at = Number(v.voidedTimeMillis) || 0;
      newest = Math.max(newest, at);
      try {
        const keys = [v.orderId, v.purchaseToken && `token-${sha(v.purchaseToken)}`].filter((k) => typeof k === 'string' && k);
        const p = keys.length ? (await db.query("SELECT id, status FROM purchases WHERE platform = 'android' AND transaction_id = ANY($1::text[]) ORDER BY id LIMIT 1", [keys])).rows[0] : null;
        if (!p) {
          const ended = await endVoidedSubscription(v.purchaseToken, { orderId: v.orderId, kind: kindOf(v) });
          if (ended === null) unknown++;
          else if (ended) subscriptionsEnded++;
          continue;
        }
        if (p.status === 'refunded') continue;
        const r = await tx((c) => refundPurchase(c, Number(p.id), { source: 'google_voided', kind: kindOf(v) }));
        if (r) {
          refunded++;
          console.log(`google voided purchase ${p.id} refunded (${r.coins} coins, ${r.diamonds} diamonds back, ${r.unrecoveredDiamonds} unrecovered)`);
        }
      } catch (e) {
        // One bad purchase must not stop the others; it is retried next round.
        failed++;
        failedAt = Math.min(failedAt, at);
        lastError = String(e.message ?? e).slice(0, 500);
        console.error('google voided refund', lastError.slice(0, 200));
      }
    }
    const next = failed ? Math.max(cursor, Math.min(newest, failedAt)) : newest;
    await db.query("UPDATE store_refund_sync SET cursor_ms = $1, last_ok_at = now(), last_error = $2 WHERE store = 'google'", [next, lastError]);
    return { checked: list.length, refunded, unknown, failed, subscriptionsEnded };
  } catch (e) {
    await db.query("UPDATE store_refund_sync SET last_error = $1 WHERE store = 'google'", [String(e.message ?? e).slice(0, 500)]).catch(() => {});
    throw e;
  } finally {
    running = false;
  }
}

let timer = null;
const round = () => syncVoidedOnce().catch((e) => e.code !== 409 && console.error('google voided sync', String(e.message ?? e).slice(0, 200)));

/** Starts the rounds when Google Play is set up and the interval isn't 0. */
export function startRefundSync() {
  if (!env.GOOGLE_SERVICE_ACCOUNT || !VOIDED_ROUND_MS || timer) return;
  const ms = VOIDED_ROUND_MS;
  timer = setInterval(round, ms);
  timer.unref();
  setTimeout(round, Math.min(ms, 60_000)).unref();
  console.log(`google voided purchases every ${EVERY_MIN} min`);
}
export const stopRefundSync = () => timer && (clearInterval(timer), (timer = null));

async function admin(req) {
  const u = await auth(req);
  if (u.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
  return u;
}

/**
 * `q`: a purchase number, a store order id (Google's GPA.…, as Play Console shows it) or an account id; empty =
 * the latest purchases. With the state of the automatic Google refund check, for the admin panel's İadeler.
 */
async function findPurchases(q) {
  const term = String(q ?? '').trim().slice(0, 200);
  // The 8-digit ID on someone's profile (public-no.mjs): their purchases too.
  const person = /^\d{8}$/.test(term) ? await whoIs(term) : null;
  const [where, args] = /^\d{1,15}$/.test(term)
    ? person
      ? [`${PLAN_PER_CALL} p.id = $1 OR p.transaction_id = $2 OR p.user_id = $3`, [Number(term), term, person.id]]
      : ['p.id = $1 OR p.transaction_id = $2', [Number(term), term]]
    : UUID.test(term.toLowerCase())
      ? ['p.user_id = $1', [term.toLowerCase()]]
      : term
        ? ['p.transaction_id = $1', [term]]
        : ['TRUE', []];
  const r = await db.query(`SELECT p.*, u.name, u.public_no FROM purchases p JOIN users u ON u.id = p.user_id WHERE ${where} ORDER BY p.id DESC LIMIT 50`, args);
  return r.rows.map((p) => ({
    id: Number(p.id),
    platform: p.platform,
    productId: p.product_id,
    transactionId: p.transaction_id,
    coins: Number(p.coins),
    bonus: Number(p.bonus),
    // The price written on the purchase (migration 119), else its pack's price before 24 Nov 2026.
    priceTl: p.price_tl !== null && p.price_tl !== undefined ? Number(p.price_tl) : (PACK_TL_BEFORE[p.product_id] ?? PACK_BY_PRODUCT.get(p.product_id)?.tl ?? null),
    status: p.status,
    sandbox: p.sandbox,
    createdAt: p.created_at,
    user: { id: p.user_id, name: p.name, publicNo: p.public_no === null || p.public_no === undefined ? null : String(p.public_no) },
  }));
}

const pub = (n) => (n === null || n === undefined ? null : String(n));

/**
 * İade edenler: store purchases refunded or charged back in the last `days` days (Google Play's voided purchases, or a
 * refund staff made), newest first, with who to reach (the buyer's ID, name, phone), what the refund took back, the
 * diamonds it couldn't (the people who kept them, by ID) and whether someone has reached the buyer yet. Since 11 Dec
 * 2026 gifts' diamonds aren't locked, so a refund mostly can't take them back: staff call the buyer (owners).
 * Refunded subscriptions (`type` 'subscription', their `days`) are in it too since 2 Jan 2027: no coins or diamonds.
 */
async function refundedPurchases(days = 90) {
  const r = await db.query(
    `SELECT p.*, u.name, u.public_no, u.phone, s.name AS by_name, s.public_no AS by_no,
            (SELECT a.detail FROM audit_events a WHERE a.action = 'purchase.refund' AND a.detail->>'purchase' = p.id::text ORDER BY a.id DESC LIMIT 1) AS detail
       FROM purchases p JOIN users u ON u.id = p.user_id LEFT JOIN users s ON s.id = p.refund_contacted_by
      WHERE p.status = 'refunded' AND p.refunded_at > now() - make_interval(days => $1::int)
      ORDER BY p.refunded_at DESC LIMIT 200`,
    [days],
  );
  const keepers = [...new Set(r.rows.flatMap((p) => (Array.isArray(p.detail?.unrecoveredBy) ? p.detail.unrecoveredBy.map((k) => k.user) : [])))];
  const who = new Map(keepers.length ? (await db.query('SELECT id, name, public_no FROM users WHERE id = ANY($1::uuid[])', [keepers])).rows.map((x) => [x.id, x]) : []);
  const packs = r.rows.map((p) => ({
    type: 'pack',
    id: Number(p.id),
    platform: p.platform,
    productId: p.product_id,
    transactionId: p.transaction_id,
    kind: p.refund_kind ?? 'refund',
    coins: Number(p.coins) + Number(p.bonus ?? 0),
    priceTl: p.price_tl !== null && p.price_tl !== undefined ? Number(p.price_tl) : (PACK_TL_BEFORE[p.product_id] ?? PACK_BY_PRODUCT.get(p.product_id)?.tl ?? null),
    createdAt: p.created_at,
    refundedAt: p.refunded_at,
    coinsBack: Number(p.refund_coins ?? 0),
    unrecoveredDiamonds: Number(p.detail?.unrecoveredDiamonds ?? 0),
    keptBy: (Array.isArray(p.detail?.unrecoveredBy) ? p.detail.unrecoveredBy : []).map((k) => ({ name: who.get(k.user)?.name ?? '—', publicNo: pub(who.get(k.user)?.public_no), diamonds: Number(k.diamonds) })),
    ...buyerOf(p),
  }));
  return [...packs, ...(await refundedSubscriptions(days))].sort((a, b) => b.refundedAt - a.refundedAt).slice(0, 200);
}

/** Who to reach about a refund, and whether someone has. */
const buyerOf = (p) => ({
  user: { name: p.name, publicNo: pub(p.public_no), phone: p.phone ?? null },
  contacted: p.refund_contacted_at ? { at: p.refund_contacted_at, by: p.by_name ?? null, byNo: pub(p.by_no), note: p.refund_contact_note ?? '' } : null,
});

/** The paid subscriptions the store took back in the last `days` days, as rows of İade edenler. */
async function refundedSubscriptions(days) {
  const r = await db.query(
    `SELECT v.*, u.name, u.public_no, u.phone, s.name AS by_name, s.public_no AS by_no
       FROM vip_subscriptions v JOIN users u ON u.id = v.user_id LEFT JOIN users s ON s.id = v.refund_contacted_by
      WHERE v.refunded_at > now() - make_interval(days => $1::int) AND NOT v.test
      ORDER BY v.refunded_at DESC LIMIT 200`,
    [days],
  );
  return r.rows.map((v) => ({
    type: 'subscription',
    id: Number(v.id),
    platform: v.platform,
    productId: v.product_id,
    transactionId: v.order_id,
    kind: v.refund_kind ?? 'refund',
    days: VIP_SUB_BY_PRODUCT.get(v.product_id)?.days ?? null,
    coins: 0,
    priceTl: v.refund_tl === null ? null : Number(v.refund_tl),
    createdAt: v.created_at,
    refundedAt: v.refunded_at,
    coinsBack: 0,
    unrecoveredDiamonds: 0,
    keptBy: [],
    ...buyerOf(v),
  }));
}

export const refundSyncRoutes = {
  async 'POST /api/admin/purchases/voided-sync'(req) {
    await admin(req);
    return syncVoidedOnce();
  },

  async 'GET /api/admin/purchases'(req, url) {
    await admin(req);
    const s = (await db.query("SELECT last_ok_at, last_error FROM store_refund_sync WHERE store = 'google'")).rows[0];
    return {
      purchases: await findPurchases(url.searchParams.get('q')),
      googleSync: { enabled: !!env.GOOGLE_SERVICE_ACCOUNT, everyMin: EVERY_MIN, lastOkAt: s?.last_ok_at ?? null, lastError: s?.last_error ?? null },
    };
  },

  /** İade edenler (refundedPurchases): `open` counts the ones nobody has reached yet. */
  async 'GET /api/admin/purchases/refunds'(req) {
    await admin(req);
    const refunds = await refundedPurchases();
    return { refunds, open: refunds.filter((x) => !x.contacted).length };
  },

  /** Marks a refunded `purchase`'s or `subscription`'s buyer as reached, with what was said (`note`, up to 500 characters). */
  async 'POST /api/admin/purchases/refund-contact'(req) {
    const u = await admin(req);
    const b = await readJson(req);
    const sub = b.subscription !== undefined;
    const id = Number(sub ? b.subscription : b.purchase);
    if (!Number.isSafeInteger(id) || id <= 0 || (sub && b.purchase !== undefined)) throw new HttpError(400, 'Geçersiz satın alma');
    const note = String(b.note ?? '').trim();
    if (!note) throw new HttpError(400, 'Görüşmeyi kısaca yazın');
    if (note.length > 500) throw new HttpError(400, 'Not en fazla 500 karakter');
    return tx(async (c) => {
      const table = sub ? 'vip_subscriptions' : 'purchases';
      const p = (await c.query(`SELECT user_id, ${sub ? 'refunded_at IS NOT NULL AND NOT test' : "status = 'refunded'"} AS refunded FROM ${table} WHERE id = $1 FOR UPDATE`, [id])).rows[0];
      if (!p) throw new HttpError(404, 'Satın alma bulunamadı');
      if (!p.refunded) throw new HttpError(409, 'Bu satın alma iade edilmemiş');
      await c.query(`UPDATE ${table} SET refund_contacted_at = now(), refund_contacted_by = $2, refund_contact_note = $3 WHERE id = $1`, [id, u.id, note]);
      await c.query('INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1, $2, $3, $4, $5)', [u.id, 'purchase.refund_contact', p.user_id, JSON.stringify({ [sub ? 'subscription' : 'purchase']: id, note }), clientIp(req)]);
      return { ok: true };
    });
  },
};
