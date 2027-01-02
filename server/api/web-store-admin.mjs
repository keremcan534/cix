// Web mağazası, the staff's side: Finance Control's "Coins Bank (Web mağaza)" pages (docs/WEB_MAGAZA.md §Yönetim).
// Every route here is an admin route (role admin) the panel calls (panel.mjs PANEL_ROUTES). What a panel user may do
// comes from their panel permissions (X-Panel-User perms):
//   app.store         see the figures, orders, buyers, webhooks, the audit; CSV reports
//   app.store_manage  packages, limits, texts, providers, the store's switch
//   app.store_money   money actions on orders (release, credit, refund, chargeback, close, recover), reviews
// Anyone with a store permission may turn on the emergency stop; turning it off is a risky change. A risky change
// (one that loosens a safeguard: rules.riskyChange, opening the store, raising a limit) needs a super admin and
// confirm: true. Everything that changes something needs a fresh sign-in (step-up): the panel sends when its user
// last proved who they are (stepUpAt, password and code); an admin in the app, their session's start. Money actions
// need two people (store settings twoPerson): one asks, another approves, and nobody decides an order of their own
// account. Every change is an audit_events row 'store.<what>' with before and after and the panel user.
//
//   GET  /api/admin/store/summary                     → { periods, channels, series, counts, store }
//   GET  /api/admin/store/orders?status=&sandbox=&channel=&q=&from=&to=&before=   → { orders, next }
//   GET  /api/admin/store/order?no=                   → { order, user, events, webhooks, actions, reviews, ledger }
//   GET  /api/admin/store/orders-csv?from=&to=&status=&sandbox=&channel= → { filename, csv }
//   GET  /api/admin/store/user?no=                    → { account, totals, orders, reviews }
//   GET  /api/admin/store/packages                    → { packages }
//   POST /api/admin/store/packages { action: create|update|retire, id?, package?, reason, confirm? } → { package }
//   GET  /api/admin/store/settings                    → { settings, v, providers, store, server }
//   POST /api/admin/store/settings { changes, reason, baseV, confirm? }  → { settings, v, changed }
//   GET  /api/admin/store/settings-history            → { rows }
//   POST /api/admin/store/emergency { on, reason, confirm? }             → { settings, v }
//   GET  /api/admin/store/providers                   → { providers, webhooks }
//   GET  /api/admin/store/actions?status=             → { actions }
//   POST /api/admin/store/actions/request { orderNo, kind, reason, evidence?, amount?, reviewId? } → { action }
//   POST /api/admin/store/actions/decide { id, approve, note? }           → { action }
//   POST /api/admin/store/actions/withdraw { id }     → { action }
//   GET  /api/admin/store/reviews?status=             → { reviews }
//   POST /api/admin/store/reviews/resolve { id, note } → { review }
//   POST /api/admin/store/reconcile { orderNo }       → { outcome, order }
//   GET  /api/admin/store/webhooks?outcome=&before=   → { webhooks, next }
//   GET  /api/admin/store/audit?before=               → { rows, next }
//   GET  /api/admin/store/links                       → { base, links, whatsapp }
//   GET  /api/admin/store/stripe-balance?fresh=1      → { configured, mode, available, pending, nextPayout, lastPayout, payoutsError, fetchedAt } | { configured, error }
//   GET  /api/admin/store/stripe-money?since=ISO      → { configured, mode, payouts, schedule, fees: [{ id, purchase, feeKurus, at }] } | { configured, error }
import { HttpError, auth, clientIp, db, env, publicNoOf, readJson, text, tx } from './core.mjs';
import { PLAY_MONEY } from './wallet.mjs';
import { ownAccounts, panelDetail, superAdmin } from './panel.mjs';
import { providerStates } from './payments/index.mjs';
import { stripeBalance, stripeMoney } from './payments/stripe.mjs';
import { ORDER_NO, RuleError, STATUSES, applyChange, packageOf, riskyChange } from './web-store-rules.mjs';
import { ACTIONS, checkOrder, orderView, packageView, recoverable, refuse, runAction, saveSettings, storeBase, storeHome, storeSettings, storeState } from './web-store.mjs';
import { ogImageOf } from './web-store-pages.mjs';
import { externalFigures } from './web-store-google.mjs';

const STEP_UP_MS = Math.max(1, Number(env.STORE_STEP_UP_MIN ?? 10)) * 60_000;
/** Stripe's balance is asked at most this often (Ana panel opens it for everyone who looks); ?fresh=1 asks now. */
const BALANCE_MS = Math.max(0, Number(env.STORE_BALANCE_CACHE_MS ?? 5 * 60_000));
let balanceKept = null;
const PERMS = ['app.store', 'app.store_manage', 'app.store_money'];

/** The store permissions of a staff member: a panel user's from the panel; an admin in the app (the owners), all. */
export function storePerms(u) {
  if (!u.panel) return new Set(PERMS);
  if (superAdmin(u)) return new Set(PERMS);
  return new Set((u.panel.perms ?? []).filter((p) => PERMS.includes(p)));
}

async function staff(req, perm = 'app.store') {
  const u = await auth(req);
  if (u.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
  const perms = storePerms(u);
  if (perm === 'any' ? !perms.size : !perms.has(perm)) throw refuse(403, 'no_permission', 'Bu işlem için Coins Bank (web mağaza) yetkin yok');
  return u;
}

/** A change needs a recent proof of who you are: the panel's stepUpAt, or the app session's start. */
export function stepUp(u) {
  const at = u.panel ? Number(u.panel.stepUpAt) : new Date(u.session_created).getTime();
  if (!(at > 0) || at > Date.now() + 60_000 || Date.now() - at > STEP_UP_MS)
    throw refuse(403, 'step_up_required', `Bu işlem için kimliğini yeniden doğrula (son ${STEP_UP_MS / 60_000} dakika içinde)`);
}

async function audit(c, u, action, target, detail, req) {
  await c.query('INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1, $2, $3, $4, $5)', [u.id, action, target, JSON.stringify({ ...detail, ...panelDetail(u) }), clientIp(req)]);
}

const reasonOf = (v) => text(v, 3, 300, 'Gerekçe');
const tl = (kurus) => (Number(kurus) / 100).toFixed(2);

/** Where an order was given (store_orders.channel), as the CSV says it. 'app' in a filter: both app builds. */
const CHANNELS = { android: 'Uygulama (Android)', iphone: 'Uygulama (iPhone)', web: 'Site' };

/** An order as staff see it: everything, with its buyer. */
const staffOrder = (o) => ({
  ...orderView(o),
  id: String(o.id),
  channel: o.channel,
  userId: o.user_id,
  user: o.u_name !== undefined ? { id: o.user_id, name: o.u_name, publicNo: o.u_public_no === null ? null : String(o.u_public_no), avatarUrl: o.u_avatar ?? null } : undefined,
  providerRef: o.provider_ref ?? null,
  paidKurus: o.paid_kurus === null ? null : Number(o.paid_kurus),
  paidCurrency: o.paid_currency ?? null,
  riskScore: o.risk_score,
  riskFlags: o.risk_flags,
  holdReason: o.hold_reason ?? null,
  failReason: o.fail_reason ?? null,
  purchaseId: o.purchase_id === null ? null : String(o.purchase_id),
  ip: o.ip,
  userAgent: o.user_agent,
  consent: o.consent,
  lang: o.lang,
  packageRev: o.package_rev,
  checkedAt: o.checked_at ?? null,
  updatedAt: o.updated_at,
});
const WITH_USER = 'SELECT o.*, u.name AS u_name, u.public_no AS u_public_no, u.avatar_url AS u_avatar FROM store_orders o JOIN users u ON u.id = o.user_id';

const dateOf = (v, what) => {
  if (v === null || v === undefined || v === '') return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || !Number.isFinite(Date.parse(`${v}T00:00:00Z`))) throw new HttpError(400, `Geçersiz ${what} tarihi`);
  return v;
};

/** Filters on the order list and the CSV, as SQL. Days are Türkiye's (UTC+3). */
function filters(url) {
  const where = [];
  const args = [];
  const add = (sql, v) => (args.push(v), where.push(sql.replaceAll('$?', `$${args.length}`)));
  const status = url.searchParams.get('status');
  if (status === 'open') where.push("o.status IN ('created', 'pending', 'held')");
  else if (status === 'suspicious') where.push("(o.status = 'held' OR o.risk_score > 0 OR o.status = 'chargeback')");
  else if (status) {
    if (!STATUSES.includes(status)) throw new HttpError(400, 'Geçersiz durum');
    add('o.status = $?', status);
  }
  const sandbox = url.searchParams.get('sandbox');
  if (sandbox === 'real') where.push('NOT o.sandbox');
  else if (sandbox === 'test') where.push('o.sandbox');
  const channel = url.searchParams.get('channel');
  if (channel === 'app') where.push("o.channel <> 'web'");
  else if (channel) {
    if (!Object.hasOwn(CHANNELS, channel)) throw new HttpError(400, 'Geçersiz satış yeri');
    add('o.channel = $?', channel);
  }
  const from = dateOf(url.searchParams.get('from'), 'başlangıç');
  const to = dateOf(url.searchParams.get('to'), 'bitiş');
  if (from) add("o.created_at >= ($?::date)::timestamp AT TIME ZONE 'Europe/Istanbul'", from);
  if (to) add("o.created_at < (($?::date) + 1)::timestamp AT TIME ZONE 'Europe/Istanbul'", to);
  const q = (url.searchParams.get('q') ?? '').trim();
  if (q) {
    if (ORDER_NO.test(q.toUpperCase())) add('o.order_no = $?', q.toUpperCase());
    else if (/^\d{3,12}$/.test(q)) add('u.public_no = $?::bigint', q);
    else if (q.length <= 200) add('(o.payment_id = $? OR o.provider_ref = $?)', q);
  }
  return { where: where.length ? `WHERE ${where.join(' AND ')}` : '', args, from, to };
}

/** A CSV cell: quoted, and a leading =, +, -, @ made harmless for spreadsheets. */
const cell = (v) => {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};

async function orderByNo(no) {
  if (typeof no !== 'string' || !ORDER_NO.test(no)) throw new HttpError(400, 'Geçersiz sipariş numarası');
  const o = (await db.query(`${WITH_USER} WHERE o.order_no = $1`, [no])).rows[0];
  if (!o) throw new HttpError(404, 'Sipariş bulunamadı');
  return o;
}

const actionView = (a) => ({
  id: String(a.id),
  orderId: String(a.order_id),
  orderNo: a.order_no ?? undefined,
  kind: a.kind,
  label: ACTIONS[a.kind]?.label ?? a.kind,
  reason: a.reason,
  evidence: a.evidence,
  amount: a.amount === null ? null : Number(a.amount),
  reviewId: a.review_id === null ? null : String(a.review_id),
  requestedBy: a.requested_by,
  requestedByName: a.req_name ?? null,
  status: a.status,
  decidedBy: a.decided_by ?? null,
  decidedByName: a.dec_name ?? null,
  decidedAt: a.decided_at ?? null,
  note: a.note,
  result: a.result,
  createdAt: a.created_at,
});
const ACTION_SQL = `SELECT a.*, o.order_no, r.name AS req_name, d.name AS dec_name FROM store_actions a JOIN store_orders o ON o.id = a.order_id
                      LEFT JOIN users r ON r.id = a.requested_by LEFT JOIN users d ON d.id = a.decided_by`;

const reviewView = (r) => ({
  id: String(r.id),
  orderId: String(r.order_id),
  orderNo: r.order_no ?? undefined,
  kind: r.kind,
  coinsRecovered: Number(r.coins_recovered),
  coinsMissing: Number(r.coins_missing),
  unrecoveredDiamonds: Number(r.unrecovered_diamonds),
  detail: r.detail,
  status: r.status,
  note: r.note,
  resolvedBy: r.resolved_by ?? null,
  resolvedAt: r.resolved_at ?? null,
  createdAt: r.created_at,
});

/** Runs an action that may run now (approved, or two people not needed), and records how it ended. */
async function execute(a, u, req) {
  let result;
  let status = 'done';
  try {
    result = await runAction(a, u.id);
  } catch (e) {
    status = 'failed';
    result = { error: e instanceof HttpError ? e.message : 'Sunucu hatası', code: e?.extra?.code ?? null };
    if (!(e instanceof HttpError)) console.error('store action', a.id, e);
  }
  const row = await tx(async (c) => {
    const x = (await c.query("UPDATE store_actions SET status = $2, result = $3, decided_at = now() WHERE id = $1 RETURNING *", [a.id, status, JSON.stringify(result)])).rows[0];
    await audit(c, u, `store.action.${status}`, a.user_id ?? null, { action: Number(a.id), kind: a.kind, order: a.order_id, result }, req);
    return x;
  });
  return { ...row, order_no: a.order_no };
}

/**
 * Real money by where the order was given, counted as the periods are: sales by when they were credited, refunds by
 * when they closed. { today, week, month, all }, each { android, iphone, web }.
 */
async function channelTotals() {
  const r = await db.query(
    `WITH p(name, since) AS (VALUES ('today', date_trunc('day', now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul'),
                                    ('week', now() - interval '7 days'), ('month', now() - interval '30 days'), ('all', '-infinity'::timestamptz))
     SELECT p.name, o.channel, count(*) FILTER (WHERE o.credited_at >= p.since) AS sales,
            coalesce(sum(o.price_kurus) FILTER (WHERE o.credited_at >= p.since), 0) AS gross,
            count(*) FILTER (WHERE o.status IN ('refunded', 'chargeback') AND o.closed_at >= p.since) AS refunds,
            coalesce(sum(o.refund_kurus) FILTER (WHERE o.status IN ('refunded', 'chargeback') AND o.closed_at >= p.since), 0) AS refunded
       FROM p CROSS JOIN store_orders o WHERE NOT o.sandbox GROUP BY p.name, o.channel`,
  );
  const out = {};
  for (const t of ['today', 'week', 'month', 'all']) out[t] = Object.fromEntries(Object.keys(CHANNELS).map((k) => [k, { sales: 0, grossKurus: 0, refunds: 0, refundedKurus: 0, netKurus: 0 }]));
  for (const x of r.rows) out[x.name][x.channel] = { sales: Number(x.sales), grossKurus: Number(x.gross), refunds: Number(x.refunds), refundedKurus: Number(x.refunded), netKurus: Number(x.gross) - Number(x.refunded) };
  return out;
}

export const storeAdminRoutes = {
  async 'GET /api/admin/store/summary'(req) {
    await staff(req);
    const { s, v } = await storeSettings({ fresh: true });
    // Sales by when they were credited; refunds by when they closed. Test money apart from real.
    const periods = (
      await db.query(
        `WITH p(name, since) AS (VALUES ('today', date_trunc('day', now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul'),
                                        ('week', now() - interval '7 days'), ('month', now() - interval '30 days'))
         SELECT p.name, o.sandbox,
                count(*) FILTER (WHERE o.credited_at >= p.since) AS sales,
                coalesce(sum(o.price_kurus) FILTER (WHERE o.credited_at >= p.since), 0) AS gross,
                coalesce(sum(o.coins + o.bonus_coins) FILTER (WHERE o.credited_at >= p.since), 0) AS coins,
                count(*) FILTER (WHERE o.status IN ('refunded', 'chargeback') AND o.closed_at >= p.since) AS refunds,
                coalesce(sum(o.refund_kurus) FILTER (WHERE o.status IN ('refunded', 'chargeback') AND o.closed_at >= p.since), 0) AS refunded,
                count(*) FILTER (WHERE o.status = 'chargeback' AND o.closed_at >= p.since) AS chargebacks,
                count(*) FILTER (WHERE o.status IN ('failed', 'expired') AND o.created_at >= p.since) AS failed,
                count(*) FILTER (WHERE o.created_at >= p.since) AS orders
           FROM p CROSS JOIN store_orders o WHERE o.created_at >= now() - interval '120 days' OR o.closed_at >= now() - interval '31 days'
          GROUP BY p.name, o.sandbox`,
      )
    ).rows;
    const empty = () => ({ sales: 0, grossKurus: 0, coins: 0, refunds: 0, refundedKurus: 0, chargebacks: 0, failed: 0, orders: 0, netKurus: 0 });
    const out = { today: { real: empty(), test: empty() }, week: { real: empty(), test: empty() }, month: { real: empty(), test: empty() } };
    for (const r of periods) {
      const x = out[r.name][r.sandbox ? 'test' : 'real'];
      Object.assign(x, { sales: Number(r.sales), grossKurus: Number(r.gross), coins: Number(r.coins), refunds: Number(r.refunds), refundedKurus: Number(r.refunded), chargebacks: Number(r.chargebacks), failed: Number(r.failed), orders: Number(r.orders) });
      x.netKurus = x.grossKurus - x.refundedKurus;
    }
    const channels = await channelTotals();
    const series = (
      await db.query(
        `SELECT to_char(d, 'YYYY-MM-DD') AS day,
                coalesce(sum(o.price_kurus) FILTER (WHERE NOT o.sandbox), 0) AS real_kurus, count(o.id) FILTER (WHERE NOT o.sandbox) AS real_sales,
                coalesce(sum(o.price_kurus) FILTER (WHERE o.sandbox), 0) AS test_kurus, count(o.id) FILTER (WHERE o.sandbox) AS test_sales
           FROM generate_series((now() AT TIME ZONE 'Europe/Istanbul')::date - 29, (now() AT TIME ZONE 'Europe/Istanbul')::date, interval '1 day') d
           LEFT JOIN store_orders o ON o.credited_at IS NOT NULL AND (o.credited_at AT TIME ZONE 'Europe/Istanbul')::date = d::date
          GROUP BY d ORDER BY d`,
      )
    ).rows.map((r) => ({ day: r.day, realKurus: Number(r.real_kurus), realSales: Number(r.real_sales), testKurus: Number(r.test_kurus), testSales: Number(r.test_sales) }));
    const c = (
      await db.query(
        `SELECT (SELECT count(*) FROM store_orders WHERE status = 'pending' AND expires_at > now()) AS pending,
                (SELECT count(*) FROM store_orders WHERE status = 'held') AS held,
                (SELECT count(*) FROM store_reviews WHERE status = 'open') AS reviews,
                (SELECT count(*) FROM store_actions WHERE status = 'pending') AS actions,
                (SELECT count(*) FROM store_webhook_events WHERE outcome = 'rejected' AND received_at > now() - interval '24 hours') AS rejected24,
                (SELECT count(*) FROM store_webhook_events WHERE outcome = 'error') AS webhook_errors,
                (SELECT count(*) FROM store_orders WHERE risk_score > 0 AND created_at > now() - interval '7 days') AS risky7`,
      )
    ).rows[0];
    return {
      periods: out,
      channels,
      series,
      counts: { pending: Number(c.pending), held: Number(c.held), openReviews: Number(c.reviews), pendingActions: Number(c.actions), rejectedWebhooks24h: Number(c.rejected24), webhookErrors: Number(c.webhook_errors), riskyOrders7d: Number(c.risky7) },
      store: { ...storeState(s, req), provider: undefined, providerName: s.provider, enabled: s.enabled, emergencyStop: s.emergencyStop, v },
    };
  },

  async 'GET /api/admin/store/orders'(req, url) {
    await staff(req);
    const { where, args } = filters(url);
    const before = url.searchParams.get('before');
    const b = before && /^\d{1,18}$/.test(before) ? before : null;
    if (b) args.push(b);
    const cond = b ? `${where ? `${where} AND` : 'WHERE'} o.id < $${args.length}` : where;
    const r = await db.query(`${WITH_USER} ${cond} ORDER BY o.id DESC LIMIT 51`, args);
    const rows = r.rows.slice(0, 50);
    return { orders: rows.map(staffOrder), next: r.rows.length > 50 ? String(rows.at(-1).id) : null };
  },

  async 'GET /api/admin/store/order'(req, url) {
    await staff(req);
    const o = await orderByNo(url.searchParams.get('no'));
    const [events, hooks, actions, reviews, ledger] = await Promise.all([
      db.query('SELECT e.*, u.name AS actor_name FROM store_order_events e LEFT JOIN users u ON u.id = e.actor WHERE e.order_id = $1 ORDER BY e.id', [o.id]),
      db.query('SELECT id, provider, event_id, signature_ok, outcome, summary, error, received_at FROM store_webhook_events WHERE order_id = $1 ORDER BY id', [o.id]),
      db.query(`${ACTION_SQL} WHERE a.order_id = $1 ORDER BY a.id`, [o.id]),
      db.query('SELECT * FROM store_reviews WHERE order_id = $1 ORDER BY id', [o.id]),
      db.query(
        `SELECT id, user_id, currency, amount, reason, ref, created_at FROM ledger
          WHERE (user_id = $1 AND ref = $2) OR ($3::bigint IS NOT NULL AND ref LIKE 'refund:' || $3::text || ':%') OR (ref LIKE 'web-recover:%' AND detail->>'webOrder' = $4)
          ORDER BY id LIMIT 200`,
        [o.user_id, `web:${o.id}`, o.purchase_id, o.order_no],
      ),
    ]);
    return {
      order: staffOrder(o),
      events: events.rows.map((e) => ({ id: String(e.id), source: e.source, from: e.from_status, to: e.to_status, detail: e.detail, actor: e.actor, actorName: e.actor_name ?? null, at: e.created_at })),
      webhooks: hooks.rows.map((w) => ({ id: String(w.id), provider: w.provider, eventId: w.event_id, signatureOk: w.signature_ok, outcome: w.outcome, summary: w.summary, error: w.error, at: w.received_at })),
      actions: actions.rows.map(actionView),
      reviews: reviews.rows.map(reviewView),
      ledger: ledger.rows.map((l) => ({ id: String(l.id), userId: l.user_id, currency: l.currency, amount: Number(l.amount), reason: l.reason, ref: l.ref, at: l.created_at })),
      possibleActions: Object.entries(ACTIONS)
        .filter(([, a]) => a.states.includes(o.status))
        .map(([kind, a]) => ({ kind, label: a.label })),
    };
  },

  async 'GET /api/admin/store/orders-csv'(req, url) {
    const u = await staff(req);
    stepUp(u);
    const { where, args, from, to } = filters(url);
    if (!from || !to) throw new HttpError(400, 'Rapor için başlangıç ve bitiş tarihi gerekli');
    if (Date.parse(to) - Date.parse(from) > 366 * 86_400_000 || Date.parse(to) < Date.parse(from)) throw new HttpError(400, 'Rapor en çok bir yıllık olabilir');
    const r = await db.query(`${WITH_USER} ${where} ORDER BY o.id LIMIT 50001`, args);
    if (r.rows.length > 50_000) throw new HttpError(413, 'Rapor çok büyük; tarih aralığını daralt');
    const head = ['siparis_no', 'olusturma', 'yukleme', 'kapanis', 'durum', 'kullanici_id', 'kullanici_adi', 'paket', 'jeton', 'ek_jeton', 'fiyat_tl', 'para_birimi', 'odenen_tl', 'iade_tl', 'saglayici', 'odeme_no', 'test', 'risk', 'bekletme_nedeni', 'hata_nedeni', 'nereden'];
    const lines = [head.join(',')];
    for (const o of r.rows)
      lines.push(
        [
          o.order_no,
          o.created_at?.toISOString(),
          o.credited_at?.toISOString() ?? '',
          o.closed_at?.toISOString() ?? '',
          o.status,
          o.u_public_no,
          o.u_name,
          o.package_code,
          o.coins,
          o.bonus_coins,
          tl(o.price_kurus),
          o.currency,
          o.paid_kurus === null ? '' : tl(o.paid_kurus),
          o.refund_kurus === null ? '' : tl(o.refund_kurus),
          o.provider,
          o.payment_id ?? '',
          o.sandbox ? 'evet' : 'hayir',
          o.risk_score,
          o.hold_reason ?? '',
          o.fail_reason ?? '',
          CHANNELS[o.channel] ?? o.channel,
        ]
          .map(cell)
          .join(','),
      );
    await tx((c) => audit(c, u, 'store.csv', null, { from, to, rows: r.rows.length, query: Object.fromEntries(url.searchParams) }, req));
    return { filename: `web-magaza-${from}_${to}.csv`, csv: `﻿${lines.join('\r\n')}\r\n`, rows: r.rows.length };
  },

  async 'GET /api/admin/store/user'(req, url) {
    await staff(req);
    const no = (url.searchParams.get('no') ?? '').replace(/\s/g, '');
    if (!/^\d{8}$/.test(no)) throw new HttpError(400, 'Kullanıcının 8 haneli ID’sini yaz');
    const u = (await db.query('SELECT * FROM users WHERE public_no = $1', [no])).rows[0];
    if (!u) throw new HttpError(404, 'Kullanıcı bulunamadı');
    const [orders, totals, reviews] = await Promise.all([
      db.query(`${WITH_USER} WHERE o.user_id = $1 ORDER BY o.id DESC LIMIT 200`, [u.id]),
      db.query(
        `SELECT sandbox, count(*) FILTER (WHERE credited_at IS NOT NULL) AS sales, coalesce(sum(price_kurus) FILTER (WHERE credited_at IS NOT NULL), 0) AS gross,
                coalesce(sum(refund_kurus) FILTER (WHERE status IN ('refunded', 'chargeback')), 0) AS refunded, count(*) FILTER (WHERE status = 'chargeback') AS chargebacks
           FROM store_orders WHERE user_id = $1 GROUP BY sandbox`,
        [u.id],
      ),
      db.query('SELECT r.*, o.order_no FROM store_reviews r JOIN store_orders o ON o.id = r.order_id WHERE o.user_id = $1 ORDER BY r.id DESC', [u.id]),
    ]);
    return {
      account: { id: u.id, publicNo: publicNoOf(u), name: u.name, avatarUrl: u.avatar_url ?? null, createdAt: u.created_at, deleted: !!u.deleted_at, coins: Number(u.coins) },
      totals: totals.rows.map((t) => ({ sandbox: t.sandbox, sales: Number(t.sales), grossKurus: Number(t.gross), refundedKurus: Number(t.refunded), chargebacks: Number(t.chargebacks) })),
      orders: orders.rows.map(staffOrder),
      reviews: reviews.rows.map(reviewView),
    };
  },

  async 'GET /api/admin/store/packages'(req) {
    await staff(req);
    const r = await db.query('SELECT p.*, u.name AS updated_by_name FROM store_packages p LEFT JOIN users u ON u.id = p.updated_by ORDER BY p.retired_at NULLS FIRST, p.sort, p.coins');
    return {
      packages: r.rows.map((p) => ({ ...packageView(p), active: p.active, sort: p.sort, titleTr: p.title_tr, titleEn: p.title_en, retiredAt: p.retired_at, updatedAt: p.updated_at, updatedByName: p.updated_by_name ?? null })),
    };
  },

  async 'POST /api/admin/store/packages'(req) {
    const u = await staff(req, 'app.store_manage');
    stepUp(u);
    const b = await readJson(req, 8_000);
    const reason = reasonOf(b.reason);
    const { s } = await storeSettings({ fresh: true });
    let p;
    try {
      p = b.action === 'retire' ? {} : packageOf(b.package, { partial: b.action === 'update' });
    } catch (e) {
      if (e instanceof RuleError) throw new HttpError(400, e.message);
      throw e;
    }
    const id = b.action === 'create' ? null : Number.isSafeInteger(b.id) ? b.id : null;
    if (b.action !== 'create' && !id) throw new HttpError(400, 'Paket seçilmedi');
    if (!['create', 'update', 'retire'].includes(b.action)) throw new HttpError(400, 'Geçersiz işlem');
    const out = await tx(async (c) => {
      const before = id ? (await c.query('SELECT * FROM store_packages WHERE id = $1 FOR UPDATE', [id])).rows[0] : null;
      if (id && !before) throw new HttpError(404, 'Paket bulunamadı');
      if (before?.retired_at) throw refuse(409, 'retired', 'Bu paket kaldırılmış; yeni paket ekle');
      const next = {
        code: p.code ?? before?.code,
        coins: p.coins ?? Number(before?.coins),
        bonus_coins: p.bonusCoins ?? Number(before?.bonus_coins ?? 0),
        price_kurus: p.priceKurus ?? Number(before?.price_kurus),
        currency: p.currency ?? before?.currency ?? 'TRY',
        active: b.action === 'retire' ? false : (p.active ?? before?.active ?? false),
        badge: p.badge !== undefined ? p.badge : (before?.badge ?? null),
        sort: p.sort ?? before?.sort ?? 0,
        title_tr: p.titleTr ?? before?.title_tr ?? '',
        title_en: p.titleEn ?? before?.title_en ?? '',
      };
      if (before && p.code && p.code !== before.code) throw refuse(409, 'code_fixed', 'Paketin bağlantı kodu değişmez (paylaşılmış bağlantılar bozulur); yeni paket ekle');
      // Selling a package past the single-order limit would sell nothing: the limit goes up first (a risky change).
      if (next.active && next.price_kurus > s.limits.orderMaxKurus) throw refuse(409, 'over_limit', 'Bu paket tek işlem limitinin üstünde; önce limit yükseltilmeli (süper yönetici)');
      // Turning a package on, a lower price or more coins: a super admin's decision, confirmed.
      const priceDrop = before && (next.price_kurus < Number(before.price_kurus) || next.coins + next.bonus_coins > Number(before.coins) + Number(before.bonus_coins));
      const turnsOn = next.active && !before?.active;
      if ((priceDrop || turnsOn) && !superAdmin(u)) throw refuse(403, 'super_admin_required', 'Paketi satışa açmak ya da daha ucuza satmak süper yöneticinin işidir');
      if ((priceDrop || turnsOn) && b.confirm !== true) throw refuse(409, 'confirm_required', 'Bu değişiklik satışı etkiler; onaylayarak tekrar gönder');
      const changedPrice = before && (next.price_kurus !== Number(before.price_kurus) || next.coins !== Number(before.coins) || next.bonus_coins !== Number(before.bonus_coins) || next.currency !== before.currency);
      let row;
      if (!before) {
        const taken = await c.query('SELECT 1 FROM store_packages WHERE code = $1', [next.code]);
        if (taken.rowCount) throw refuse(409, 'code_taken', 'Bu bağlantı kodu kullanılıyor');
        row = (
          await c.query(
            `INSERT INTO store_packages (code, coins, bonus_coins, price_kurus, currency, active, badge, sort, title_tr, title_en, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
            [next.code, next.coins, next.bonus_coins, next.price_kurus, next.currency, next.active, next.badge, next.sort, next.title_tr, next.title_en, u.id],
          )
        ).rows[0];
      } else {
        row = (
          await c.query(
            `UPDATE store_packages SET coins = $2, bonus_coins = $3, price_kurus = $4, currency = $5, active = $6, badge = $7, sort = $8, title_tr = $9, title_en = $10,
                    rev = rev + $11, retired_at = CASE WHEN $12 THEN now() ELSE retired_at END, updated_at = now(), updated_by = $13
              WHERE id = $1 RETURNING *`,
            [id, next.coins, next.bonus_coins, next.price_kurus, next.currency, next.active, next.badge, next.sort, next.title_tr, next.title_en, changedPrice ? 1 : 0, b.action === 'retire', u.id],
          )
        ).rows[0];
      }
      await audit(c, u, `store.package.${b.action}`, null, { package: Number(row.id), code: row.code, before: before ? packageView(before) : null, beforeActive: before?.active ?? null, after: packageView(row), afterActive: row.active, reason }, req);
      return row;
    });
    return { package: { ...packageView(out), active: out.active, sort: out.sort, titleTr: out.title_tr, titleEn: out.title_en, retiredAt: out.retired_at } };
  },

  async 'GET /api/admin/store/settings'(req) {
    await staff(req);
    const row = await storeSettings({ fresh: true });
    return {
      settings: row.s,
      v: row.v,
      updatedAt: row.updatedAt,
      providers: providerStates(row.s),
      store: { ...storeState(row.s, req), provider: undefined },
      server: {
        playMoney: PLAY_MONEY,
        storeDisabled: env.STORE_DISABLED === '1',
        approvedProviders: String(env.STORE_PROVIDERS_APPROVED ?? '').split(',').map((x) => x.trim()).filter(Boolean),
        base: storeBase(req) || null,
        // The store's home page as buyers open it (https://similarclub.online/magaza).
        home: storeHome(req) || null,
      },
      // The app's card option (Google Play billing choice): whether this server reports to Google, and how it goes.
      google: await externalFigures(),
    };
  },

  async 'POST /api/admin/store/settings'(req) {
    const u = await staff(req, 'app.store_manage');
    stepUp(u);
    const b = await readJson(req, 16_000);
    const reason = reasonOf(b.reason);
    if (b.changes === null || typeof b.changes !== 'object' || Array.isArray(b.changes)) throw new HttpError(400, 'Değişiklik yok');
    if ('emergencyStop' in b.changes) throw new HttpError(400, 'Acil durdurma kendi düğmesinden yapılır');
    // A risky change is checked against what it would make, before saving (saveSettings checks again in its transaction).
    const cur = await storeSettings({ fresh: true });
    let next;
    try {
      next = applyChange(cur.stored, b.changes).next;
    } catch (e) {
      if (e instanceof RuleError) throw new HttpError(400, e.message);
      throw e;
    }
    const risky = riskyChange(cur.s, next);
    if (risky && !superAdmin(u)) throw refuse(403, 'super_admin_required', 'Bu değişiklik bir güvenlik sınırını gevşetiyor; süper yönetici yapabilir');
    if (risky && b.confirm !== true) throw refuse(409, 'confirm_required', 'Bu değişiklik bir güvenlik sınırını gevşetiyor; onaylayarak tekrar gönder');
    // The store opens only with a provider that may take payments here (payments/index.mjs).
    if (next.enabled && !cur.s.enabled && !storeState({ ...next, emergencyStop: false }, req).open) throw refuse(409, 'no_provider', 'Ödeme alabilecek bir sağlayıcı yok; mağaza açılamaz');
    const out = await saveSettings(b.changes, { actor: u.id, reason, baseV: b.baseV, detail: { risky, ...panelDetail(u) }, ip: clientIp(req) });
    return { settings: out.next, v: out.v, changed: out.changed };
  },

  async 'GET /api/admin/store/settings-history'(req) {
    await staff(req);
    const r = await db.query('SELECT l.*, u.name AS actor_name FROM store_settings_log l LEFT JOIN users u ON u.id = l.actor ORDER BY l.id DESC LIMIT 100');
    return { rows: r.rows.map((x) => ({ id: String(x.id), v: x.v, before: x.before, after: x.after, actor: x.actor, actorName: x.actor_name ?? null, reason: x.reason, at: x.created_at })) };
  },

  /** The emergency stop: no new order, nothing paid is credited (held for staff). On: anyone with a store permission, at once. */
  async 'POST /api/admin/store/emergency'(req) {
    const u = await staff(req, 'any');
    const b = await readJson(req, 2_000);
    if (typeof b.on !== 'boolean') throw new HttpError(400, 'Açık ya da kapalı seç');
    const reason = reasonOf(b.reason);
    if (!b.on) {
      stepUp(u);
      if (!superAdmin(u)) throw refuse(403, 'super_admin_required', 'Acil durdurmayı yalnız süper yönetici kaldırabilir');
      if (b.confirm !== true) throw refuse(409, 'confirm_required', 'Mağaza yeniden satışa açılacak; onaylayarak tekrar gönder');
    }
    const out = await saveSettings({ emergencyStop: b.on }, { actor: u.id, reason, detail: { emergency: b.on, ...panelDetail(u) }, ip: clientIp(req) });
    return { settings: out.next, v: out.v };
  },

  async 'GET /api/admin/store/providers'(req) {
    await staff(req);
    const { s } = await storeSettings({ fresh: true });
    const w = await db.query(
      `SELECT provider, outcome, count(*) AS n, max(received_at) AS last FROM store_webhook_events WHERE received_at > now() - interval '7 days' GROUP BY provider, outcome ORDER BY provider, outcome`,
    );
    return { providers: providerStates(s), webhooks: w.rows.map((x) => ({ provider: x.provider, outcome: x.outcome, count: Number(x.n), last: x.last })) };
  },

  // The Stripe account's money (payments/stripe.mjs stripeBalance), kept 5 minutes; a failure is kept a minute so a
  // broken key doesn't send every look to Stripe. Read only.
  async 'GET /api/admin/store/stripe-balance'(req, url) {
    await staff(req);
    const now = Date.now();
    const kept = balanceKept;
    if (kept && url.searchParams.get('fresh') !== '1' && now - kept.at < (kept.value.error ? Math.min(BALANCE_MS, 60_000) : BALANCE_MS)) return kept.value;
    let value;
    try {
      const b = await stripeBalance();
      value = b ? { configured: true, ...b, fetchedAt: new Date(now).toISOString() } : { configured: false, error: 'Stripe anahtarı girilmemiş (STRIPE_SECRET_KEY)' };
    } catch (e) {
      value = { configured: true, error: e.message || 'Stripe’a ulaşılamadı', fetchedAt: new Date(now).toISOString() };
    }
    balanceKept = { at: now, value };
    return value;
  },

  // Stripe's payouts to our bank and the fees it really kept (payments/stripe.mjs stripeMoney), which the panel reads
  // every hour (its server/stripe-payouts.ts). `purchase`: the sale's event key in the panel's books (finance-sync.mjs);
  // a sale's fee whose order isn't credited yet waits for a later read.
  async 'GET /api/admin/store/stripe-money'(req, url) {
    await staff(req);
    const asked = url.searchParams.get('since');
    const oldest = Date.now() - 60 * 86_400_000;
    const since = asked ? new Date(asked) : new Date(oldest);
    if (!Number.isFinite(since.getTime())) throw new HttpError(400, 'Geçersiz tarih');
    let m;
    try {
      m = await stripeMoney(since.getTime() < oldest ? new Date(oldest) : since);
    } catch (e) {
      return { configured: true, error: e.message || 'Stripe’a ulaşılamadı' };
    }
    if (!m) return { configured: false, error: 'Stripe anahtarı girilmemiş (STRIPE_SECRET_KEY)' };
    const nos = m.fees.map((f) => f.orderNo).filter(Boolean);
    const r = nos.length ? await db.query('SELECT order_no, purchase_id FROM store_orders WHERE order_no = ANY($1) AND purchase_id IS NOT NULL', [nos]) : { rows: [] };
    const purchase = new Map(r.rows.map((o) => [o.order_no, `purchase-${o.purchase_id}`]));
    const fees = m.fees.filter((f) => !f.orderNo || purchase.has(f.orderNo)).map(({ orderNo, ...f }) => ({ id: f.id, purchase: orderNo ? purchase.get(orderNo) : null, feeKurus: f.feeKurus, at: f.at }));
    return { configured: true, ...m, fees };
  },

  async 'GET /api/admin/store/actions'(req, url) {
    await staff(req);
    const status = url.searchParams.get('status');
    if (status && !['pending', 'done', 'rejected', 'failed', 'withdrawn'].includes(status)) throw new HttpError(400, 'Geçersiz durum');
    const r = await db.query(`${ACTION_SQL} ${status ? 'WHERE a.status = $1' : ''} ORDER BY a.id DESC LIMIT 200`, status ? [status] : []);
    return { actions: r.rows.map(actionView) };
  },

  async 'POST /api/admin/store/actions/request'(req) {
    const u = await staff(req, 'app.store_money');
    stepUp(u);
    const b = await readJson(req, 4_000);
    const o = await orderByNo(b.orderNo);
    const kind = b.kind;
    if (!ACTIONS[kind]) throw new HttpError(400, 'Geçersiz işlem');
    if (!ACTIONS[kind].states.includes(o.status)) throw refuse(409, 'wrong_state', `Sipariş bu işlem için uygun durumda değil (${o.status})`);
    if (ownAccounts(u).includes(o.user_id)) throw refuse(403, 'own_account', 'Kendi hesabının siparişinde işlem yapamazsın');
    const reason = text(b.reason, 3, 500, 'Gerekçe');
    const evidence = b.evidence === undefined || b.evidence === null ? '' : text(b.evidence, 0, 200, 'Kanıt');
    let amount = null;
    let reviewId = null;
    if (kind === 'recover') {
      reviewId = Number.isSafeInteger(b.reviewId) ? b.reviewId : null;
      if (!reviewId) throw new HttpError(400, 'İnceleme kaydı seçilmedi');
      const { review, left } = await recoverable(db, reviewId);
      if (!review || Number(review.order_id) !== Number(o.id)) throw refuse(409, 'no_review', 'İnceleme kaydı bu siparişe ait değil');
      amount = Number.isSafeInteger(b.amount) && b.amount > 0 ? b.amount : null;
      if (!amount) throw new HttpError(400, 'Geri alınacak jeton sayısı gerekli');
      if (amount > left) throw refuse(409, 'over_missing', `Bu inceleme için en çok ${left} jeton geri alınabilir`);
    }
    const { s } = await storeSettings({ fresh: true });
    let a;
    try {
      a = await tx(async (c) => {
        const row = (
          await c.query('INSERT INTO store_actions (order_id, kind, reason, evidence, requested_by, amount, review_id) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *', [
            o.id,
            kind,
            reason,
            evidence,
            u.id,
            amount,
            reviewId,
          ])
        ).rows[0];
        await audit(c, u, 'store.action.request', o.user_id, { action: Number(row.id), kind, order: o.order_no, reason, evidence, amount, review: reviewId }, req);
        return row;
      });
    } catch (e) {
      if (e.code === '23505') throw refuse(409, 'action_pending', 'Bu sipariş için onay bekleyen bir işlem zaten var');
      throw e;
    }
    // Two people off (a super admin's choice): it runs now, with the requester as its decider.
    if (!s.twoPerson) {
      await db.query('UPDATE store_actions SET decided_by = $2 WHERE id = $1', [a.id, u.id]);
      return { action: actionView(await execute({ ...a, user_id: o.user_id, order_no: o.order_no }, u, req)) };
    }
    return { action: actionView({ ...a, order_no: o.order_no }) };
  },

  async 'POST /api/admin/store/actions/decide'(req) {
    const u = await staff(req, 'app.store_money');
    stepUp(u);
    const b = await readJson(req, 2_000);
    if (!Number.isSafeInteger(b.id)) throw new HttpError(400, 'İşlem seçilmedi');
    if (typeof b.approve !== 'boolean') throw new HttpError(400, 'Onayla ya da reddet');
    const note = b.note === undefined || b.note === null ? '' : text(b.note, 0, 500, 'Not');
    const cur = (await db.query(`${ACTION_SQL} WHERE a.id = $1`, [b.id])).rows[0];
    if (!cur) throw new HttpError(404, 'İşlem bulunamadı');
    if (cur.status !== 'pending' || cur.decided_by) throw refuse(409, 'decided', 'Bu işlem zaten karara bağlandı');
    if (cur.requested_by === u.id) throw refuse(403, 'same_person', 'İsteyen kişi kendi işlemini onaylayamaz; başka bir yetkili onaylamalı');
    const o = (await db.query('SELECT user_id FROM store_orders WHERE id = $1', [cur.order_id])).rows[0];
    if (ownAccounts(u).includes(o.user_id)) throw refuse(403, 'own_account', 'Kendi hesabının siparişinde karar veremezsin');
    // Claimed by this decider first: two approvers at once can't both run it.
    const claimed = await db.query("UPDATE store_actions SET decided_by = $2, note = $3 WHERE id = $1 AND status = 'pending' AND decided_by IS NULL RETURNING *", [cur.id, u.id, note]);
    if (!claimed.rowCount) throw refuse(409, 'decided', 'Bu işlem zaten karara bağlandı');
    if (!b.approve) {
      const row = await tx(async (c) => {
        const x = (await c.query("UPDATE store_actions SET status = 'rejected', decided_at = now() WHERE id = $1 RETURNING *", [cur.id])).rows[0];
        await audit(c, u, 'store.action.rejected', o.user_id, { action: Number(cur.id), kind: cur.kind, order: cur.order_no, note }, req);
        return x;
      });
      return { action: actionView({ ...cur, ...row }) };
    }
    return { action: actionView({ ...(await execute({ ...claimed.rows[0], user_id: o.user_id, order_no: cur.order_no }, u, req)), req_name: cur.req_name, dec_name: u.name }) };
  },

  async 'POST /api/admin/store/actions/withdraw'(req) {
    const u = await staff(req, 'app.store_money');
    const b = await readJson(req, 1_000);
    if (!Number.isSafeInteger(b.id)) throw new HttpError(400, 'İşlem seçilmedi');
    const row = await tx(async (c) => {
      const x = (await c.query("UPDATE store_actions SET status = 'withdrawn', decided_at = now() WHERE id = $1 AND status = 'pending' AND decided_by IS NULL AND requested_by = $2 RETURNING *", [b.id, u.id])).rows[0];
      if (!x) throw refuse(409, 'cannot_withdraw', 'Yalnız kendi isteğini, karar verilmeden geri çekebilirsin');
      await audit(c, u, 'store.action.withdrawn', null, { action: Number(x.id), kind: x.kind, order: x.order_id }, req);
      return x;
    });
    return { action: actionView(row) };
  },

  async 'GET /api/admin/store/reviews'(req, url) {
    await staff(req);
    const status = url.searchParams.get('status');
    if (status && !['open', 'resolved'].includes(status)) throw new HttpError(400, 'Geçersiz durum');
    const r = await db.query(`SELECT r.*, o.order_no FROM store_reviews r JOIN store_orders o ON o.id = r.order_id ${status ? 'WHERE r.status = $1' : ''} ORDER BY r.id DESC LIMIT 200`, status ? [status] : []);
    return { reviews: r.rows.map(reviewView) };
  },

  async 'POST /api/admin/store/reviews/resolve'(req) {
    const u = await staff(req, 'app.store_money');
    stepUp(u);
    const b = await readJson(req, 4_000);
    if (!Number.isSafeInteger(b.id)) throw new HttpError(400, 'İnceleme seçilmedi');
    const note = text(b.note, 3, 1000, 'Not');
    const row = await tx(async (c) => {
      const x = (await c.query("UPDATE store_reviews SET status = 'resolved', note = $2, resolved_by = $3, resolved_at = now() WHERE id = $1 AND status = 'open' RETURNING *", [b.id, note, u.id])).rows[0];
      if (!x) throw refuse(409, 'not_open', 'Bu inceleme açık değil');
      await audit(c, u, 'store.review.resolve', null, { review: Number(x.id), order: Number(x.order_id), kind: x.kind, note }, req);
      return x;
    });
    return { review: reviewView(row) };
  },

  /** Asks the order's provider now and applies its answer (the same as the reconcile job does). */
  async 'POST /api/admin/store/reconcile'(req) {
    const u = await staff(req, 'app.store_money');
    const b = await readJson(req, 1_000);
    const o = await orderByNo(b.orderNo);
    if (!['created', 'pending', 'failed', 'expired'].includes(o.status)) throw refuse(409, 'wrong_state', 'Bu sipariş için sağlayıcıya sorulacak bir şey yok');
    const r = await checkOrder(o, 'admin', { actor: u.id, reconcile: true });
    await tx((c) => audit(c, u, 'store.reconcile', o.user_id, { order: o.order_no, outcome: r.outcome }, req));
    return { outcome: r.outcome, order: staffOrder((await db.query(`${WITH_USER} WHERE o.id = $1`, [o.id])).rows[0]) };
  },

  async 'GET /api/admin/store/webhooks'(req, url) {
    await staff(req);
    const outcome = url.searchParams.get('outcome');
    if (outcome && !['processed', 'ignored', 'rejected', 'error'].includes(outcome)) throw new HttpError(400, 'Geçersiz sonuç');
    const before = url.searchParams.get('before');
    const b = before && /^\d{1,18}$/.test(before) ? before : null;
    const r = await db.query(
      `SELECT w.*, o.order_no FROM store_webhook_events w LEFT JOIN store_orders o ON o.id = w.order_id
        WHERE ($1::text IS NULL OR w.outcome = $1) AND ($2::bigint IS NULL OR w.id < $2) ORDER BY w.id DESC LIMIT 101`,
      [outcome, b],
    );
    const rows = r.rows.slice(0, 100);
    return {
      webhooks: rows.map((w) => ({ id: String(w.id), provider: w.provider, eventId: w.event_id, signatureOk: w.signature_ok, outcome: w.outcome, orderNo: w.order_no ?? null, summary: w.summary, error: w.error, ip: w.ip, at: w.received_at })),
      next: r.rows.length > 100 ? String(rows.at(-1).id) : null,
    };
  },

  async 'GET /api/admin/store/audit'(req, url) {
    await staff(req);
    const before = url.searchParams.get('before');
    const b = before && /^\d{1,18}$/.test(before) ? before : null;
    const r = await db.query(
      `SELECT a.id, a.actor, u.name AS actor_name, a.action, a.target, a.detail, a.ip, a.created_at FROM audit_events a LEFT JOIN users u ON u.id = a.actor
        WHERE a.action LIKE 'store.%' AND ($1::bigint IS NULL OR a.id < $1) ORDER BY a.id DESC LIMIT 101`,
      [b],
    );
    const rows = r.rows.slice(0, 100);
    return { rows: rows.map((x) => ({ id: String(x.id), actor: x.actor, actorName: x.actor_name ?? null, action: x.action, target: x.target, detail: x.detail, ip: x.ip, at: x.created_at })), next: r.rows.length > 100 ? String(rows.at(-1).id) : null };
  },

  /** Each package's own link (WhatsApp shares it; the preview comes from the page's Open Graph tags). */
  async 'GET /api/admin/store/links'(req) {
    await staff(req);
    const { s } = await storeSettings({ fresh: true });
    const home = storeHome(req);
    const r = await db.query('SELECT * FROM store_packages WHERE retired_at IS NULL ORDER BY sort, coins');
    return {
      base: home || null,
      whatsapp: { links: s.whatsapp.links, catalog: s.whatsapp.catalog, number: s.whatsapp.number },
      links: r.rows.map((p) => ({ code: p.code, active: p.active, coins: Number(p.coins), priceKurus: Number(p.price_kurus), url: home ? `${home}/package/${p.code}` : null, image: home ? `${home}${ogImageOf(Number(p.coins))}` : null })),
    };
  },
};

/** Every route here, for PANEL_ROUTES (panel.mjs). */
export const STORE_PANEL_ROUTES = Object.keys(storeAdminRoutes);
