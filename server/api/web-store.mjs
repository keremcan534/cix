// Web mağazası (Coins Bank web store, docs/WEB_MAGAZA.md): the money core. Orders, their payment and crediting,
// refunds and chargebacks, the staff actions that need two people, and the job that asks providers about orders
// nobody told us about. Routes: web-store-routes.mjs (buyers), web-store-admin.mjs (staff); pages:
// web-store-pages.mjs.
//
// The rules that keep the money right:
//   - The server sets every price: an order takes the package's coins and price from store_packages; the page sends
//     what it showed, and a moved price is a 409 price_changed (nothing is ordered).
//   - Coins are credited only from the provider's own answer (a signed webhook, then the provider's API asked again
//     when the provider is set to: verifyOnWebhook; or the provider's API asked by the return page or the reconcile
//     job). The browser reaching the success page credits nothing.
//   - Everything that changes an order runs in one transaction with the order row locked (FOR UPDATE) first, then
//     the account rows (as every wallet route locks accounts): a webhook sent 100 times, at once or late, credits
//     once. The purchase row (UNIQUE platform, transaction_id), the ledger ref `web:<order id>` (a server ref with
//     ':', which no client can take first) and UNIQUE (provider, payment_id) are the last guards.
//   - A paid order whose amount or currency differs from the order, whose card country isn't allowed, that the risk
//     score or a limit stops, that arrives during the emergency stop, or whose account is gone or banned is held
//     ('held'): money in, no coins, staff decide (release with two people, or refund).
//   - Credited coins are an ordinary store purchase (purchases.platform 'web', lots of channel 'web'; sandbox and the
//     mock: 'test', play money), so a refund or chargeback takes them back the way a Google Play refund does
//     (jeton.mjs refundPurchase: unspent coins wherever they went, still-locked gift diamonds, agency commission). What
//     it can't take back (coins already spent, diamonds already unlocked) opens a review for staff.
import { HttpError, PLAN_PER_CALL, ageOf, canSignIn, db, env, liveBan, ownUrl, tx } from './core.mjs';
import { CREW_ACCOUNT_CODE, CREW_BUY_WHY, isCrew } from './crew-rule.mjs';
import { PLAY_MONEY, TEST_DAILY, creditCoins, paidCoins, playCoinsToday, spendCoins } from './wallet.mjs';
import { addVipPoints } from './vip-month.mjs';
import { refundPurchase } from './jeton.mjs';
import { lineWallet } from './live-line.mjs';
import { idVerified } from './verify.mjs';
import { CUSTOM_CODE, IDEM, OPEN, RuleError, applyChange, customMax, customOpen, customQuote, daysSince, money, newOrderNo, riskOf, settingsOf } from './web-store-rules.mjs';
import { normalizeEvent } from './payments/provider.mjs';
import { providerNamed, usableProvider } from './payments/index.mjs';
import { topupNotice } from './topup-notice.mjs';
import { reportExternalRound } from './web-store-google.mjs';

/** A refusal with a code the page translates (its Turkish sentence is the fallback). */
export const refuse = (status, code, message, extra = {}) => Object.assign(new HttpError(status, message), { extra: { code, ...extra } });

/** Test servers only: make a crediting fail half way (STORE_TEST_FAULT=after_credit), for the rollback test. */
const FAULT = PLAY_MONEY && env.ALLOW_TEST_TOPUP === '1' ? (env.STORE_TEST_FAULT ?? '') : '';

// --- Settings --------------------------------------------------------------------------------------------------
let settingsCache = { at: 0, row: null };
const SETTINGS_MS = Number(env.STORE_SETTINGS_CACHE_MS ?? 3000);

/** { v, stored, s }: the version, what was saved, and the settings in force (rules.settingsOf). */
export async function storeSettings({ fresh = false } = {}) {
  if (!fresh && settingsCache.row && Date.now() - settingsCache.at < SETTINGS_MS) return settingsCache.row;
  const r = (await db.query('SELECT value, v, updated_at, updated_by FROM store_settings WHERE id = 1')).rows[0];
  const row = { v: r?.v ?? 0, stored: r?.value ?? {}, s: settingsOf(r?.value ?? {}), updatedAt: r?.updated_at ?? null, updatedBy: r?.updated_by ?? null };
  settingsCache = { at: Date.now(), row };
  return row;
}

/**
 * Saves a change (rules.applyChange) on version `baseV` (another save in between: 409 stale), with its log row and
 * an audit row, in one transaction. Returns the new settings row.
 */
export async function saveSettings(changes, { actor, reason, baseV, detail = {}, ip = '' }) {
  try {
    const out = await tx(async (c) => {
      const cur = (await c.query('SELECT value, v FROM store_settings WHERE id = 1 FOR UPDATE')).rows[0];
      if (baseV !== undefined && baseV !== null && baseV !== cur.v) throw refuse(409, 'stale', 'Ayarlar bu arada değişti; sayfayı yenileyip tekrar dene', { v: cur.v });
      const before = settingsOf(cur.value);
      const { next, stored, changed } = applyChange(cur.value, changes);
      const v = cur.v + 1;
      await c.query('UPDATE store_settings SET value = $1, v = $2, updated_at = now(), updated_by = $3 WHERE id = 1', [JSON.stringify(stored), v, actor]);
      await c.query('INSERT INTO store_settings_log (v, before, after, actor, reason) VALUES ($1, $2, $3, $4, $5)', [v, JSON.stringify(before), JSON.stringify(next), actor, reason]);
      await c.query("INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1, 'store.settings', NULL, $2, $3)", [actor, JSON.stringify({ v, changed, reason, ...detail }), ip]);
      return { before, next, changed, v };
    });
    settingsCache = { at: 0, row: null };
    return out;
  } catch (e) {
    if (e instanceof RuleError) throw new HttpError(400, e.message);
    throw e;
  }
}

// --- The store's address (docs/WEB_MAGAZA.md › Adres) -----------------------------------------------------------
// The store's pages live under a root: /store at this server's own address, and, once STORE_PUBLIC_URL names one, the
// path of the public address too (https://similarclub.online/magaza: the website's proxy, website/magaza/index.php,
// passes similarclub.online/magaza/… on to this server's /magaza/… as it is). A page links within the root it was
// asked at; links that leave the page (Stripe's way back, WhatsApp previews, the legal texts) use the public address.
export const STORE_ROOT = '/store';

/**
 * STORE_PUBLIC_URL when the store can live there: https and a host (maybe a port), and maybe one path segment, such
 * as /magaza; http only for this machine (a local test of the proxy). { origin, root }, root '/store' when no path is
 * given; else null.
 */
function storeUrlSet() {
  const m = /^(https:\/\/[a-z0-9.-]+(?::\d{1,5})?|http:\/\/(?:127\.0\.0\.1|localhost)(?::\d{1,5})?)(\/[a-z0-9-]{1,32})?\/*$/i.exec(String(env.STORE_PUBLIC_URL ?? '').trim());
  if (!m || /^\/api$/i.test(m[2] ?? '')) return null;
  return { origin: m[1].toLowerCase(), root: (m[2] ?? STORE_ROOT).toLowerCase() };
}

/** The public address's root when it is not /store (/magaza), else null. */
const publicRoot = () => {
  const set = storeUrlSet();
  return set && set.root !== STORE_ROOT ? set.root : null;
};

/** The store root a path is under ('/store', or the public one such as '/magaza'), or null. */
export function storeRootOf(pathname) {
  for (const root of [STORE_ROOT, publicRoot()]) if (root && (pathname === root || pathname.startsWith(`${root}/`))) return root;
  return null;
}

/** Where the buttons of a page under `root` send their calls: /api/store, or <root>/api through the proxy. */
export const storeApiOf = (root) => (root === STORE_ROOT ? '/api/store' : `${root}/api`);

/**
 * A call under the public root's /api (/magaza/api/login/start) as the store's own route (/api/store/login/start), or
 * null. Never a provider's webhook: those come here directly, signed (STORE_WEBHOOK_PATH).
 */
export function storeApiAlias(pathname) {
  const root = publicRoot();
  if (!root || !pathname.startsWith(`${root}/api/`)) return null;
  const rest = pathname.slice(`${root}/api/`.length);
  return rest && !rest.startsWith('webhook') ? { root, pathname: `/api/store/${rest}` } : null;
}

let proxyWarnedAt = 0;
/**
 * A request the website's proxy passed on (website/magaza/index.php marks it) whose X-Forwarded-For holds one address
 * only: Caddy didn't trust the proxy, so every buyer shows as the proxy's address (sign-in codes and orders per
 * address, the risk checks). Logged at most once an hour, with the address to add to Caddy's trusted_proxies.
 */
export function noteStoreProxy(req) {
  if (req.headers['x-store-proxy'] !== '1') return;
  const xff = String(req.headers['x-forwarded-for'] ?? '');
  if (xff.includes(',') || Date.now() - proxyWarnedAt < 3_600_000) return;
  proxyWarnedAt = Date.now();
  console.log(`store proxy: requests come from ${xff.trim().slice(0, 64) || req.socket?.remoteAddress} without the buyer's address; add it to the Caddyfile's trusted_proxies (docs/WEB_MAGAZA.md › Adres)`);
}

/**
 * Where a store page asked for under /store lives now, or '' when it is served here. Only once STORE_PUBLIC_URL names
 * a public address with its own path (https://similarclub.online/magaza): an old link to /store/… then opens there,
 * path and query kept. Its files (/store/assets, /store/og: a preview WhatsApp already took) and the order pages a
 * payment started at the old address comes back to stay here, where the buyer is signed in.
 */
export function storeMovedTo(req, url) {
  const set = storeUrlSet();
  if (!set || set.root === STORE_ROOT || storeRootOf(url.pathname) !== STORE_ROOT) return '';
  if (/^\/store\/(assets|og|order|receipt|mock-checkout)\//.test(url.pathname)) return '';
  return `${set.origin}${set.root}${url.pathname.slice(STORE_ROOT.length) || '/'}${url.search}`;
}

/**
 * The scheme and host buyers reach the store at, with no slash at the end: STORE_PUBLIC_URL's, else this server's
 * (PUBLIC_URL or https://DOMAIN). On a machine with neither (tests, a laptop), the request's own host when it is this
 * machine.
 */
export function storeBase(req) {
  const set = storeUrlSet();
  if (set) return set.origin;
  return serverBase(req);
}

/** This server's own address (where providers' webhooks come), else the request's host when it is this machine. */
function serverBase(req) {
  const own = ownUrl();
  if (own) return own;
  const host = String(req?.headers?.host ?? '');
  return /^(127\.0\.0\.1|localhost)(:\d{1,5})?$/.test(host) ? `http://${host}` : '';
}

/** The store's home page as buyers know it (https://similarclub.online/magaza), or '' when its address isn't known. */
export function storeHome(req) {
  const set = storeUrlSet();
  if (set) return `${set.origin}${set.root}`;
  const base = serverBase(req);
  return base ? `${base}${STORE_ROOT}` : '';
}

/**
 * Whether the store takes orders now, and why not: { open, reason, provider, sandbox }. reason: disabled_env
 * (STORE_DISABLED=1), disabled (the panel's switch), emergency (Acil durdurma), no_provider (none usable here),
 * no_url (the store's address isn't known).
 */
export function storeState(s, req) {
  if (env.STORE_DISABLED === '1') return { open: false, reason: 'disabled_env' };
  if (s.emergencyStop) return { open: false, reason: 'emergency' };
  if (!s.enabled) return { open: false, reason: 'disabled' };
  const p = usableProvider(s.provider, s);
  if (!p) return { open: false, reason: 'no_provider' };
  if (req && !storeBase(req)) return { open: false, reason: 'no_url' };
  return { open: true, reason: null, provider: p, sandbox: p.sandbox };
}

// --- Packages --------------------------------------------------------------------------------------------------
export const packageView = (p, lang = 'tr') => ({
  id: Number(p.id),
  code: p.code,
  coins: Number(p.coins),
  bonusCoins: Number(p.bonus_coins),
  priceKurus: Number(p.price_kurus),
  currency: p.currency,
  badge: p.badge ?? null,
  title: (lang === 'en' ? p.title_en : p.title_tr) || '',
  rev: p.rev,
});

/**
 * "Daha fazla satın al" as pages and the catalog show it, or null when it can't be bought now (off, or the single-order
 * limit is below its least amount): the rate, the least and most coins, the gift rule.
 */
export function customView(s) {
  const c = s.custom;
  if (!customOpen(c, s.limits.orderMaxKurus)) return null;
  return { per1000Kurus: c.per1000Kurus, minCoins: c.minCoins, maxCoins: customMax(c, s.limits.orderMaxKurus), bonusOverCoins: c.bonusOverCoins, bonusPercent: c.bonusPercent, currency: 'TRY' };
}

/** Packages on sale, in shelf order. */
export async function activePackages() {
  return (await db.query('SELECT * FROM store_packages WHERE active AND retired_at IS NULL ORDER BY sort, coins')).rows;
}

// --- Orders: what the buyer and staff see ---------------------------------------------------------------------
/** An order as its buyer sees it (no risk score, no IP). The checkout link only while it can still be paid. */
export function orderView(o) {
  const payable = o.status === 'pending' && o.checkout_url && new Date(o.expires_at).getTime() > Date.now();
  return {
    no: o.order_no,
    status: o.status,
    package: o.package_code,
    coins: Number(o.coins),
    bonusCoins: Number(o.bonus_coins),
    priceKurus: Number(o.price_kurus),
    currency: o.currency,
    provider: providerNamed(o.provider)?.label ?? o.provider,
    sandbox: o.sandbox,
    paymentId: o.payment_id ?? null,
    createdAt: o.created_at,
    creditedAt: o.credited_at ?? null,
    closedAt: o.closed_at ?? null,
    expiresAt: o.expires_at,
    refundKurus: o.refund_kurus === null || o.refund_kurus === undefined ? null : Number(o.refund_kurus),
    // Why it didn't go through, in words the buyer may read (never a risk rule).
    failReason: o.status === 'failed' || o.status === 'expired' ? (o.fail_reason ?? null) : null,
    held: o.status === 'held',
    checkoutUrl: payable ? o.checkout_url : null,
    consentVersion: o.consent?.version ?? null,
  };
}

/** Writes one line of the order's history. */
async function event(c, o, source, to, detail = {}, actor = null) {
  await c.query('INSERT INTO store_order_events (order_id, source, from_status, to_status, detail, actor) VALUES ($1, $2, $3, $4, $5, $6)', [o.id, source, o.status, to, JSON.stringify(detail), actor]);
}

async function setStatus(c, o, source, to, fields = {}, detail = {}, actor = null) {
  const cols = Object.keys(fields);
  const sets = cols.map((k, i) => `${k} = $${i + 3}`);
  const closed = ['credited', 'failed', 'expired', 'refunded', 'chargeback'].includes(to) && !OPEN.has(to) ? ', closed_at = coalesce(closed_at, now())' : '';
  await c.query(`UPDATE store_orders SET status = $2, updated_at = now()${closed}${sets.length ? `, ${sets.join(', ')}` : ''} WHERE id = $1`, [o.id, to, ...cols.map((k) => fields[k])]);
  await event(c, o, source, to, detail, actor);
  Object.assign(o, fields, { status: to });
}

// --- Limits and risk -------------------------------------------------------------------------------------------
/** What counts against an account's limits: orders still payable, held, or credited (not refunded ones). */
const COUNTS = `(status IN ('credited', 'held') OR (status IN ('created', 'pending') AND expires_at > now()))`;

/** The account's web orders as limits and risk count them. */
export async function accountFigures(q, userId) {
  const r = await q.query(
    `SELECT coalesce(sum(price_kurus) FILTER (WHERE ${COUNTS} AND created_at > now() - interval '24 hours'), 0) AS day,
            coalesce(sum(price_kurus) FILTER (WHERE ${COUNTS} AND created_at > now() - interval '30 days'), 0) AS month,
            count(*) FILTER (WHERE created_at > now() - interval '1 hour') AS hour_orders,
            count(*) FILTER (WHERE status IN ('created', 'pending') AND expires_at > now()) AS open_orders,
            count(*) FILTER (WHERE status = 'failed' AND fail_reason = 'payment_failed' AND created_at > now() - interval '24 hours') AS failed24,
            count(*) FILTER (WHERE status = 'credited') AS credited,
            count(*) FILTER (WHERE status = 'refunded') AS refunds
       FROM store_orders WHERE user_id = $1`,
    [userId],
  );
  const x = r.rows[0];
  const cb = await q.query("SELECT count(*) AS n FROM purchases WHERE user_id = $1 AND refund_kind = 'chargeback'", [userId]);
  return {
    day: Number(x.day),
    month: Number(x.month),
    hourOrders: Number(x.hour_orders),
    openOrders: Number(x.open_orders),
    failed24h: Number(x.failed24),
    credited: Number(x.credited),
    refunds: Number(x.refunds),
    chargebacks: Number(cb.rows[0].n),
  };
}

/** The daily limit for this account: a new account's smaller one for its first days. */
export const dailyLimitOf = (s, u) => (daysSince(u.created_at) < s.limits.newAccountDays ? s.limits.newAccountDailyKurus : s.limits.dailyKurus);

/** How much more the account may buy now (kuruş), for the page: the smallest room left under every limit. */
export async function roomLeft(s, u) {
  const f = await accountFigures(db, u.id);
  return {
    orderMaxKurus: s.limits.orderMaxKurus,
    dailyLeftKurus: Math.max(0, dailyLimitOf(s, u) - f.day),
    monthlyLeftKurus: Math.max(0, s.limits.monthlyKurus - f.month),
    dailyKurus: dailyLimitOf(s, u),
    monthlyKurus: s.limits.monthlyKurus,
  };
}

/** The account checks every order and every crediting makes: not deleted, not banned, old enough, country allowed. */
async function accountProblem(q, s, userId) {
  const u = (await q.query('SELECT u.*, x.country AS profile_country FROM users u LEFT JOIN profile_extras x ON x.user_id = u.id WHERE u.id = $1', [userId])).rows[0];
  if (!u || u.deleted_at) return { code: 'account_gone', message: 'Bu hesap artık yok' };
  if (await liveBan(q, u.id, [])) return { code: 'account_banned', message: 'Hesabın kısıtlı olduğu için satın alma yapılamıyor' };
  if (await isCrew(q, u.id)) return { code: CREW_ACCOUNT_CODE, message: CREW_BUY_WHY };
  if (!u.birth_date) return s.requireBirthDate ? { code: 'birth_date_required', message: 'Satın alma için uygulamada profiline doğum tarihini eklemelisin' } : { u };
  if (ageOf(u.birth_date) < s.minAge) return { code: 'age', message: `Satın alma ${s.minAge} yaşından büyükler içindir` };
  return { u };
}

// --- Creating an order -----------------------------------------------------------------------------------------
/**
 * A buyer's order (POST /api/store/orders). `b`: { package, priceKurus, currency, coins, bonusCoins, idem, publicNo,
 * consent: { terms, instant, version }, lang }: the package as the page showed it and the consents it asked for.
 * `extToken`: Google Play's token when the app opens the order itself (web-store-app.mjs), else the session's.
 * `channel`: where it was given, told by the route that took it, never by the request: 'android', 'iphone' or 'web'.
 * Returns { order, checkoutUrl, replay }.
 */
/** Google Play's external transaction token of the app link that opened this store session (the latest), or null. */
export async function sessionExtToken(q, sessionHash) {
  const r = await q.query('SELECT ext_token FROM store_app_links WHERE session_hash = $1 AND ext_token IS NOT NULL ORDER BY used_at DESC LIMIT 1', [sessionHash]);
  return r.rows[0]?.ext_token ?? null;
}

export async function createOrder(u, b, { req, ip, userAgent, extToken: playToken = null, channel = 'web' }) {
  if (typeof b.idem !== 'string' || !IDEM.test(b.idem)) throw new HttpError(400, 'Geçersiz istek kimliği');
  // The same tap again (a retry, a double tap): the order it made, with its payment page if it can still be paid.
  const prev = (await db.query('SELECT * FROM store_orders WHERE user_id = $1 AND idem_key = $2', [u.id, b.idem])).rows[0];
  if (prev) return { order: orderView(prev), checkoutUrl: orderView(prev).checkoutUrl, replay: true };

  const { s } = await storeSettings({ fresh: true });
  const state = storeState(s, req);
  if (!state.open) throw refuse(503, 'store_closed', 'Web mağazası şu an satış yapmıyor', { reason: state.reason });
  if (b.publicNo !== undefined && b.publicNo !== null && String(b.publicNo) !== String(u.public_no)) throw refuse(409, 'account_changed', 'Oturumdaki hesap değişti; sayfayı yenile');
  const c0 = b.consent ?? {};
  if (c0.terms !== true || c0.instant !== true) throw refuse(400, 'consent_required', 'Ödemeden önce sözleşmeleri onaylaman ve jetonların hemen yüklenmesini kabul etmen gerekiyor');
  if (c0.version !== s.legal.version) throw refuse(409, 'terms_changed', 'Sözleşmeler güncellendi; sayfayı yenileyip yeniden onayla', { version: s.legal.version });
  const lang = b.lang === 'en' ? 'en' : 'tr';

  // "Daha fazla satın al": the coins the buyer typed, priced here (rules.customQuote); the page sends the quote it
  // showed and any difference is a price_changed, as for a package. It has no store_packages row (package_id NULL).
  let pkg;
  if (b.package === CUSTOM_CODE) {
    let q;
    try {
      q = customQuote(s.custom, s.limits.orderMaxKurus, { coins: b.coins });
    } catch (e) {
      if (e instanceof RuleError) throw refuse(409, 'custom_unavailable', e.message, { custom: customView(s) });
      throw e;
    }
    if (b.priceKurus !== q.priceKurus || b.currency !== q.currency || (b.bonusCoins ?? 0) !== q.bonusCoins)
      throw refuse(409, 'price_changed', 'Fiyat ya da hediye jetonu değişti; yeni hâlini kontrol et', { quote: q, custom: customView(s) });
    pkg = { id: null, code: CUSTOM_CODE, rev: 0, coins: q.coins, bonus_coins: q.bonusCoins, price_kurus: q.priceKurus, currency: q.currency, active: true };
  } else {
    pkg = typeof b.package === 'string' ? (await db.query('SELECT * FROM store_packages WHERE code = $1 AND retired_at IS NULL', [b.package])).rows[0] : null;
    if (!pkg || !pkg.active) throw refuse(409, 'package_unavailable', 'Bu paket şu an satışta değil');
    // The page sends what it showed: any difference (price, currency, coins) and nothing is ordered.
    if (b.priceKurus !== Number(pkg.price_kurus) || b.currency !== pkg.currency || b.coins !== Number(pkg.coins) || (b.bonusCoins ?? 0) !== Number(pkg.bonus_coins))
      throw refuse(409, 'price_changed', 'Paketin fiyatı ya da içeriği değişti; yeni hâlini kontrol et', { package: packageView(pkg, lang) });
  }

  const acct = await accountProblem(db, s, u.id);
  if (!acct.u) throw refuse(403, acct.code, acct.message);
  const price = Number(pkg.price_kurus);
  if (price > s.limits.orderMaxKurus) throw refuse(409, 'limit_order', 'Bu paket tek işlem limitinin üstünde', { limitKurus: s.limits.orderMaxKurus });
  const provider = state.provider;

  let order;
  try {
    order = await tx(async (c) => {
      // One order at a time per account, so two taps at once can't both pass the limits.
      await c.query("SELECT pg_advisory_xact_lock(hashtext('store-order:' || $1::text))", [u.id]);
      const again = (await c.query('SELECT * FROM store_orders WHERE user_id = $1 AND idem_key = $2', [u.id, b.idem])).rows[0];
      if (again) return { ...again, replay: true };
      const f = await accountFigures(c, u.id);
      const daily = dailyLimitOf(s, acct.u);
      if (f.hourOrders >= s.limits.ordersPerHour) throw refuse(429, 'limit_hourly', 'Bir saatte çok fazla sipariş açtın; biraz sonra tekrar dene');
      if (f.openOrders >= s.limits.openOrdersMax) throw refuse(409, 'too_many_open', 'Ödenmeyi bekleyen siparişlerin var; önce onları tamamla ya da süreleri dolsun');
      if (f.failed24h >= s.limits.failedPerDay) throw refuse(429, 'too_many_failed', 'Son 24 saatte çok fazla başarısız ödeme oldu; yarın tekrar dene ya da destekle iletişime geç');
      if (f.day + price > daily) throw refuse(409, 'limit_daily', 'Günlük satın alma limitine ulaşıldı', { leftKurus: Math.max(0, daily - f.day), limitKurus: daily });
      if (f.month + price > s.limits.monthlyKurus) throw refuse(409, 'limit_monthly', 'Aylık satın alma limitine ulaşıldı', { leftKurus: Math.max(0, s.limits.monthlyKurus - f.month), limitKurus: s.limits.monthlyKurus });
      // KYC: past this much in 30 days, an approved ID check first (the app's Ben › Kimlik Doğrulamam, verify.mjs).
      if (s.limits.kycMonthlyKurus > 0 && f.month + price > s.limits.kycMonthlyKurus && !(await idVerified(u.id, c)))
        throw refuse(403, 'kyc_required', `30 günde ${money(s.limits.kycMonthlyKurus)} üstü alım için önce uygulamada Ben › Kimlik Doğrulamam'dan kimliğini doğrulamalısın`, { limitKurus: s.limits.kycMonthlyKurus });
      const ipRow = (
        await c.query(
          `SELECT count(*) FILTER (WHERE created_at > now() - interval '1 hour') AS hour,
                  count(DISTINCT user_id) FILTER (WHERE user_id <> $2) AS others
             FROM store_orders WHERE ip = $1 AND created_at > now() - interval '24 hours'`,
          [ip, u.id],
        )
      ).rows[0];
      if (ip && Number(ipRow.hour) >= s.limits.ipOrdersPerHour) throw refuse(429, 'limit_ip', 'Bu bağlantıdan çok fazla sipariş açıldı; biraz sonra tekrar dene');
      if (s.limits.globalDailyKurus > 0) {
        const g = Number((await c.query(`SELECT coalesce(sum(price_kurus), 0) AS n FROM store_orders WHERE ${COUNTS} AND created_at > now() - interval '24 hours'`)).rows[0].n);
        if (g + price > s.limits.globalDailyKurus) throw refuse(503, 'limit_global', 'Web mağazası bugünkü satış sınırına ulaştı; yarın tekrar dene');
      }
      const contact = (await c.query('SELECT EXISTS (SELECT 1 FROM auth_identities WHERE user_id = $1) AS any', [u.id])).rows[0].any || !!acct.u.phone;
      const country = acct.u.profile_country;
      const risk = riskOf({
        chargebacks: f.chargebacks,
        refunds: f.refunds,
        accountAgeDays: daysSince(acct.u.created_at),
        failed24h: f.failed24h,
        ipAccounts24h: ip ? Number(ipRow.others) : 0,
        firstPurchase: f.credited === 0,
        priceKurus: price,
        dailyLimitKurus: daily,
        noContact: !contact,
        countryMismatch: !!country && !s.countries.includes(country),
      });
      if (risk.score >= s.risk.blockScore) throw refuse(403, 'risk_blocked', 'Bu satın alma şu an yapılamıyor. Destek ekibimizle iletişime geçebilirsin.');
      const consent = { terms: true, instant: true, version: s.legal.version, at: new Date().toISOString(), ip, lang };
      // A session the app opened through Google Play's billing choice (web-store-app.mjs): the order carries Play's
      // token, and is reported to Google once credited.
      const extToken = playToken ?? (u.session_hash ? await sessionExtToken(c, u.session_hash) : null);
      let o;
      for (let i = 0; ; i++) {
        try {
          o = (
            await c.query(
              `INSERT INTO store_orders (order_no, user_id, package_id, package_code, package_rev, coins, bonus_coins, price_kurus, currency, provider, sandbox,
                                         expires_at, idem_key, ip, user_agent, lang, consent, risk_score, risk_flags, ext_token, channel)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, now() + make_interval(mins => $12), $13, $14, $15, $16, $17, $18, $19, $20, $21) RETURNING *`,
              [newOrderNo(), u.id, pkg.id, pkg.code, pkg.rev, pkg.coins, pkg.bonus_coins, price, pkg.currency, provider.name, provider.sandbox, s.orderTtlMin, b.idem, ip, userAgent, lang, JSON.stringify(consent), risk.score, risk.flags, extToken, extToken ? 'android' : channel],
            )
          ).rows[0];
          break;
        } catch (e) {
          // A taken order number (10 random characters: practically never): another one.
          if (e.code === '23505' && /order_no/.test(e.constraint ?? '') && i < 3) continue;
          throw e;
        }
      }
      await c.query("INSERT INTO store_order_events (order_id, source, from_status, to_status, detail) VALUES ($1, 'customer', NULL, 'created', $2)", [o.id, JSON.stringify({ risk })]);
      return o;
    });
  } catch (e) {
    // The same idempotency key from two requests at once: the one that got in.
    if (e.code === '23505' && /idem/.test(e.constraint ?? '')) {
      const o = (await db.query('SELECT * FROM store_orders WHERE user_id = $1 AND idem_key = $2', [u.id, b.idem])).rows[0];
      return { order: orderView(o), checkoutUrl: orderView(o).checkoutUrl, replay: true };
    }
    throw e;
  }
  if (order.replay) return { order: orderView(order), checkoutUrl: orderView(order).checkoutUrl, replay: true };

  // The provider's payment page, outside the transaction (a network call). A failure leaves the order failed, on record.
  // The way back is where the buyer is signed in: the public address when the order came through it (index.mjs sets
  // req.storeRoot) or there is no other, else this server's /store (a page opened there before the move). The
  // webhook: this server's own address.
  const home = req.storeRoot || !publicRoot() ? storeHome(req) : `${serverBase(req)}${STORE_ROOT}`;
  try {
    const co = await provider.createCheckout(order, {
      home,
      returnUrl: `${home}/order/${order.order_no}`,
      webhookUrl: `${serverBase(req)}/api/store/webhook/${provider.name}`,
      lang,
      customer: { id: u.id, name: u.name, publicNo: u.public_no === null ? null : String(u.public_no) },
    });
    if (!co || typeof co.redirectUrl !== 'string' || !/^https?:\/\//.test(co.redirectUrl) || typeof co.providerRef !== 'string') throw new Error('provider returned no checkout');
    const expires = co.expiresAt && Number.isFinite(new Date(co.expiresAt).getTime()) ? new Date(Math.min(new Date(co.expiresAt).getTime(), new Date(order.expires_at).getTime())) : null;
    order = await tx(async (c) => {
      const o = (await c.query('SELECT * FROM store_orders WHERE id = $1 FOR UPDATE', [order.id])).rows[0];
      if (o.status !== 'created') return o;
      await setStatus(c, o, 'system', 'pending', { provider_ref: co.providerRef, checkout_url: co.redirectUrl, ...(expires && { expires_at: expires }) });
      return o;
    });
  } catch (e) {
    console.error('store checkout', provider.name, e?.message ?? e);
    await tx(async (c) => {
      const o = (await c.query('SELECT * FROM store_orders WHERE id = $1 FOR UPDATE', [order.id])).rows[0];
      if (o.status === 'created') await setStatus(c, o, 'system', 'failed', { fail_reason: 'checkout_failed' }, { error: String(e?.message ?? e).slice(0, 200) });
    });
    throw refuse(502, 'checkout_failed', 'Ödeme sayfası şu an açılamadı; biraz sonra tekrar dene');
  }
  return { order: orderView(order), checkoutUrl: order.checkout_url, replay: false };
}

// --- A payment's news, from wherever it came -------------------------------------------------------------------
/**
 * Applies what the provider said about an order (`ev`, a PaymentEvent) in one transaction with the order locked.
 * `source`: webhook | verify | reconcile | admin. Returns { order, outcome }: outcome credited, held, failed,
 * expired, refunded, chargeback, already (nothing to do: a copy, or a late word on a finished order), ignored.
 */
export async function applyPayment(orderId, rawEvent, { source, actor = null, external = false } = {}) {
  const ev = normalizeEvent(rawEvent);
  if (!ev) return { order: null, outcome: 'ignored' };
  const { s } = await storeSettings();
  const out = await tx(async (c) => {
    const o = (await c.query('SELECT * FROM store_orders WHERE id = $1 FOR UPDATE', [orderId])).rows[0];
    if (!o) return { order: null, outcome: 'ignored' };
    await c.query('UPDATE store_orders SET checked_at = now() WHERE id = $1', [o.id]);
    if (ev.paymentId && o.payment_id && ev.paymentId !== o.payment_id && (ev.status === 'paid' || ev.status === 'refunded' || ev.status === 'chargeback')) {
      // A second payment for an order already paid (the buyer paid twice): never credited again; staff refund it.
      if (ev.status === 'paid') {
        const seen = await c.query("SELECT 1 FROM store_reviews WHERE order_id = $1 AND kind = 'duplicate_payment' AND detail->>'paymentId' = $2", [o.id, ev.paymentId]);
        if (!seen.rowCount) {
          await c.query("INSERT INTO store_reviews (order_id, kind, detail) VALUES ($1, 'duplicate_payment', $2)", [o.id, JSON.stringify({ paymentId: ev.paymentId, amountKurus: ev.amountKurus ?? null, currency: ev.currency ?? null })]);
          await event(c, o, source, o.status, { duplicatePayment: ev.paymentId }, actor);
        }
      }
      return { order: o, outcome: 'ignored' };
    }
    if (ev.status === 'paid') return paid(c, o, ev, s, source, actor);
    if (ev.status === 'refunded' || ev.status === 'chargeback') return reversed(c, o, ev, source, actor, { external });
    if (ev.status === 'failed' || ev.status === 'expired') {
      if (o.status !== 'created' && o.status !== 'pending') return { order: o, outcome: 'already' };
      await setStatus(c, o, source, ev.status, { fail_reason: ev.status === 'failed' ? 'payment_failed' : 'expired', ...(ev.paymentId && !o.payment_id && { payment_id: ev.paymentId }) }, {}, actor);
      return { order: o, outcome: ev.status };
    }
    return { order: o, outcome: 'already' };
  });
  if (out.outcome === 'credited') afterCredit(out.order);
  else if ((out.outcome === 'refunded' || out.outcome === 'chargeback') && out.order?.ext_token) void reportExternalRound();
  return out;
}

/**
 * Once an order's coins are committed: the top-up notice with the cash sound (topup-notice.mjs, once per order), and
 * the report to Google when the app's link brought it (web-store-google.mjs). Never throws.
 */
function afterCredit(o) {
  if (!o) return;
  const bonus = Number(o.bonus_coins);
  void topupNotice({ target: o.user_id, ref: `web:${o.id}`, coins: Number(o.coins), source: 'web', gifts: bonus ? [`+${bonus.toLocaleString('tr-TR')} hediye jeton`] : [], sandbox: o.sandbox, order: o.order_no });
  if (o.ext_token) void reportExternalRound();
}

/** Why a paid order may not be credited on its own (then it is held), or null. */
async function holdReason(c, o, ev, s) {
  if (ev.amountKurus !== Number(o.price_kurus) || ev.currency !== o.currency) return 'amount_mismatch';
  if (ev.sandbox !== undefined && ev.sandbox !== o.sandbox) return 'sandbox_mismatch';
  // Real money on a play-money server would mix with test coins (no payout would ever be possible here).
  if (!o.sandbox && PLAY_MONEY) return 'real_money_on_test_server';
  if (o.sandbox && !PLAY_MONEY) return 'sandbox_on_real_server';
  if (s.emergencyStop) return 'emergency';
  const acct = await accountProblem(c, s, o.user_id);
  if (!acct.u) return 'account';
  if (ev.cardCountry && !s.countries.includes(ev.cardCountry)) return 'country';
  if (o.risk_score >= s.risk.holdScore) return 'risk';
  // The limits again: orders paid since this one was opened count now.
  const r = await c.query(
    `SELECT coalesce(sum(price_kurus) FILTER (WHERE created_at > now() - interval '24 hours'), 0) AS day,
            coalesce(sum(price_kurus), 0) AS month
       FROM store_orders WHERE user_id = $1 AND id <> $2 AND status IN ('credited', 'held') AND created_at > now() - interval '30 days'`,
    [o.user_id, o.id],
  );
  if (Number(r.rows[0].day) + Number(o.price_kurus) > dailyLimitOf(s, acct.u)) return 'limit';
  if (Number(r.rows[0].month) + Number(o.price_kurus) > s.limits.monthlyKurus) return 'limit';
  if (o.sandbox && TEST_DAILY !== Infinity && (await playCoinsToday(c, o.user_id)) + Number(o.coins) + Number(o.bonus_coins) > TEST_DAILY) return 'test_cap';
  return null;
}

async function paid(c, o, ev, s, source, actor, { release = false } = {}) {
  if (['credited', 'refunded', 'chargeback'].includes(o.status) || (o.status === 'held' && !release)) return { order: o, outcome: 'already' };
  const fields = {
    ...(!o.payment_id && ev.paymentId && { payment_id: ev.paymentId }),
    ...(ev.amountKurus !== undefined && { paid_kurus: ev.amountKurus }),
    ...(ev.currency && { paid_currency: ev.currency }),
  };
  const why = release ? null : await holdReason(c, o, ev, s);
  if (why) {
    await setStatus(c, o, source, 'held', { ...fields, hold_reason: why }, { amountKurus: ev.amountKurus ?? null, currency: ev.currency ?? null, cardCountry: ev.cardCountry ?? null }, actor);
    if (why === 'amount_mismatch') await c.query("INSERT INTO store_reviews (order_id, kind, detail) VALUES ($1, 'mismatch', $2)", [o.id, JSON.stringify({ paidKurus: ev.amountKurus ?? null, paidCurrency: ev.currency ?? null, priceKurus: Number(o.price_kurus), currency: o.currency })]);
    return { order: o, outcome: 'held' };
  }
  Object.assign(o, fields);
  await credit(c, o, source, actor, fields);
  return { order: o, outcome: 'credited' };
}

/**
 * Credits a paid order: the purchase row, its coin lots and the ledger row, then the order with what the provider said
 * (`fields`: its payment id and the amount paid). The caller locked the order.
 */
async function credit(c, o, source, actor, fields = {}) {
  // An account waiting to be erased gets what it paid for: it may still come back (account-wait.mjs).
  const user = (await c.query(`SELECT id FROM users u WHERE id = $1 AND ${canSignIn('u')} FOR UPDATE`, [o.user_id])).rows[0];
  if (!user) throw refuse(409, 'account_gone', 'Bu hesap artık yok');
  const transaction = `${o.provider}:${o.payment_id ?? o.provider_ref ?? o.order_no}`;
  const ref = `web:${o.id}`;
  const product = `web_${o.package_code}`;
  const p = await c.query(
    `INSERT INTO purchases (user_id, platform, product_id, transaction_id, coins, bonus, sandbox, extra, price_tl, store_price, store_currency)
     VALUES ($1, 'web', $2, $3, $4, 0, $5, $6, $7, $8, $9) RETURNING id`,
    [o.user_id, product, transaction, o.coins, o.sandbox, o.bonus_coins, Number(o.price_kurus) / 100, o.paid_kurus === null || o.paid_kurus === undefined ? null : Number(o.paid_kurus) / 100, o.paid_currency ?? null],
  );
  const purchaseId = Number(p.rows[0].id);
  await creditCoins(
    c,
    o.user_id,
    [
      { channel: o.sandbox ? 'test' : 'web', amount: Number(o.coins), purchaseId },
      { channel: 'bonus', amount: Number(o.bonus_coins), purchaseId },
    ],
    Number(o.bonus_coins) ? `Jeton satın alma (+${Number(o.bonus_coins).toLocaleString('tr-TR')} hediye jeton)` : 'Jeton satın alma',
    ref,
    null,
    { actor, detail: { purchase: purchaseId, platform: 'web', product, transaction, order: o.order_no, ...(o.sandbox && { sandbox: true }) } },
  );
  // SVIP points are for coins someone paid for (purchases.mjs does the same).
  if (!o.sandbox) await addVipPoints(c, o.user_id, Number(o.coins), 'web', ref);
  if (FAULT === 'after_credit') throw new Error('test fault after credit');
  await setStatus(c, o, source, 'credited', { ...fields, purchase_id: purchaseId, credited_at: new Date() }, { purchase: purchaseId }, actor);
}

/**
 * A refund or chargeback the provider reports (or staff record). A credited order's coins go back the way a store
 * refund's do; what couldn't come back opens a review. A partial refund takes nothing back on its own: staff decide.
 */
async function reversed(c, o, ev, source, actor, { external = false } = {}) {
  const kind = ev.status === 'chargeback' ? 'chargeback' : 'refund';
  const paidKurus = Number(o.paid_kurus ?? o.price_kurus);
  if (o.status === 'refunded' || o.status === 'chargeback') {
    if (kind === 'chargeback' && o.status === 'refunded') await event(c, o, source, o.status, { chargebackAfterRefund: true }, actor);
    return { order: o, outcome: 'already' };
  }
  if (ev.refundKurus !== undefined && ev.refundKurus < paidKurus && kind === 'refund') {
    const seen = await c.query("SELECT 1 FROM store_reviews WHERE order_id = $1 AND kind = 'mismatch' AND detail->>'partialRefundKurus' = $2", [o.id, String(ev.refundKurus)]);
    if (!seen.rowCount) {
      await c.query("INSERT INTO store_reviews (order_id, kind, detail) VALUES ($1, 'mismatch', $2)", [o.id, JSON.stringify({ partialRefundKurus: ev.refundKurus, paidKurus })]);
      await event(c, o, source, o.status, { partialRefundKurus: ev.refundKurus }, actor);
    }
    return { order: o, outcome: 'ignored' };
  }
  const to = kind === 'chargeback' ? 'chargeback' : 'refunded';
  const refundKurus = ev.refundKurus ?? paidKurus;
  if (o.status === 'credited' && o.purchase_id) {
    const r = await refundPurchase(c, Number(o.purchase_id), { actor, source: `web_${source}`, kind });
    const total = Number(o.coins) + Number(o.bonus_coins);
    const recovered = r ? r.coins : total;
    const missing = Math.max(0, total - recovered);
    const lost = r ? r.unrecoveredDiamonds : 0;
    await setStatus(c, o, source, to, { refund_kurus: refundKurus }, { coinsRecovered: recovered, coinsMissing: missing, unrecoveredDiamonds: lost, ...(external && { external: true }) }, actor);
    if (missing > 0 || lost > 0 || kind === 'chargeback')
      await c.query('INSERT INTO store_reviews (order_id, kind, coins_recovered, coins_missing, unrecovered_diamonds, detail) VALUES ($1, $2, $3, $4, $5, $6)', [
        o.id,
        kind,
        recovered,
        missing,
        lost,
        JSON.stringify({ purchase: Number(o.purchase_id), refundKurus }),
      ]);
    return { order: o, outcome: to };
  }
  if (o.status === 'held') {
    // Paid, never credited: the money goes back and nothing else changes.
    await setStatus(c, o, source, to, { refund_kurus: refundKurus }, { held: true, ...(external && { external: true }) }, actor);
    if (kind === 'chargeback') await c.query("INSERT INTO store_reviews (order_id, kind, detail) VALUES ($1, 'chargeback', $2)", [o.id, JSON.stringify({ held: true, refundKurus })]);
    return { order: o, outcome: to };
  }
  // A refund for an order that never took money here (failed, expired, still pending): on record only.
  await event(c, o, source, o.status, { reversal: kind, refundKurus }, actor);
  return { order: o, outcome: 'ignored' };
}

// --- Asking the provider ---------------------------------------------------------------------------------------
/**
 * Asks the order's provider about it (getPaymentStatus) and applies the answer. Used by the return page (at most
 * every 5 seconds an order), the reconcile job and staff. Returns the outcome, or 'unavailable' when the provider
 * couldn't answer.
 */
export async function checkOrder(o, source = 'verify', { actor = null, reconcile = false } = {}) {
  const p = providerNamed(o.provider);
  if (!p) return { outcome: 'unavailable' };
  let ev;
  try {
    ev = reconcile ? await p.reconcilePayment(o) : await p.getPaymentStatus(o);
  } catch (e) {
    console.error('store provider status', o.provider, e?.message ?? e);
    await db.query('UPDATE store_orders SET checked_at = now() WHERE id = $1', [o.id]);
    return { outcome: 'unavailable' };
  }
  const n = normalizeEvent(ev);
  if (!n) return { outcome: 'ignored' };
  // A payment the provider still waits for, past the order's time: it ended.
  if (n.status === 'pending' && new Date(o.expires_at).getTime() + 10 * 60_000 < Date.now() && (o.status === 'pending' || o.status === 'created')) return applyPayment(o.id, { status: 'expired' }, { source, actor });
  if (n.status === 'pending') {
    await db.query('UPDATE store_orders SET checked_at = now() WHERE id = $1', [o.id]);
    return { outcome: 'already' };
  }
  return applyPayment(o.id, n, { source, actor });
}

/** A webhook's events, each applied once (store_webhook_events). Returns how they ended. */
export async function processWebhook(providerName, raw, headers, payloadSha) {
  const p = providerNamed(providerName);
  if (!p) throw new HttpError(404, 'Bulunamadı');
  const events = await p.handleWebhook(raw, headers);
  const results = [];
  for (const rawEv of Array.isArray(events) ? events : []) {
    const ev = normalizeEvent(rawEv);
    if (!ev || !ev.eventId) continue;
    // New, or one that failed before (the provider retries it): processed now. A copy of a processed one: nothing.
    const row = (
      await db.query(
        `INSERT INTO store_webhook_events (provider, event_id, signature_ok, outcome, payload_sha, summary)
         VALUES ($1, $2, true, 'processed', $3, $4)
         ON CONFLICT (provider, event_id) DO UPDATE SET outcome = 'processed', error = NULL WHERE store_webhook_events.outcome = 'error'
         RETURNING id`,
        [p.name, ev.eventId, payloadSha, JSON.stringify({ status: ev.status, orderRef: ev.orderRef ?? null, paymentId: ev.paymentId ?? null, amountKurus: ev.amountKurus ?? null, currency: ev.currency ?? null })],
      )
    ).rows[0];
    if (!row) {
      results.push('duplicate');
      continue;
    }
    try {
      const o = (
        await db.query(
          `SELECT * FROM store_orders WHERE provider = $1 AND (($2::text IS NOT NULL AND payment_id = $2) OR ($3::text IS NOT NULL AND order_no = $3) OR ($2::text IS NOT NULL AND provider_ref = $2))
            ORDER BY id LIMIT 1`,
          [p.name, ev.paymentId ?? null, ev.orderRef ?? null],
        )
      ).rows[0];
      if (!o) {
        await db.query("UPDATE store_webhook_events SET outcome = 'ignored', error = 'unknown order' WHERE id = $1", [row.id]);
        results.push('ignored');
        continue;
      }
      let use = ev;
      // A 'paid' word is believed only once the provider's own API says the same (verifyOnWebhook).
      if (ev.status === 'paid' && p.verifyOnWebhook) {
        const v = normalizeEvent(await p.verifyPayment({ ...o, payment_id: o.payment_id ?? ev.paymentId }));
        if (!v || v.status !== 'paid') {
          await db.query("UPDATE store_webhook_events SET outcome = 'ignored', order_id = $2, error = 'verify did not confirm' WHERE id = $1", [row.id, o.id]);
          results.push('unconfirmed');
          continue;
        }
        use = { ...v, paymentId: v.paymentId ?? ev.paymentId };
      }
      const r = await applyPayment(o.id, use, { source: 'webhook' });
      await db.query('UPDATE store_webhook_events SET order_id = $2 WHERE id = $1', [row.id, o.id]);
      results.push(r.outcome);
    } catch (e) {
      // Marked so the provider's retry is processed again; the 500 tells it to retry.
      await db.query("UPDATE store_webhook_events SET outcome = 'error', error = $2 WHERE id = $1", [row.id, String(e?.message ?? e).slice(0, 500)]);
      throw e;
    }
  }
  return results;
}

// --- Staff actions (two people) -------------------------------------------------------------------------------
/** What each action does, and on which order states it may run. */
export const ACTIONS = {
  release: { states: ['held'], label: 'Bekleyen ödemeyi onayla ve jetonları yükle' },
  credit: { states: ['pending', 'failed', 'expired'], label: 'Sağlayıcıya sorup ödenmişse yükle' },
  refund: { states: ['credited', 'held'], label: 'Sağlayıcıdan iade et' },
  refund_external: { states: ['credited', 'held'], label: 'Sağlayıcı panelinden yapılmış iadeyi işle' },
  chargeback: { states: ['credited', 'held'], label: 'Ters ibraz (chargeback) işle' },
  close: { states: ['created', 'pending'], label: 'Ödenmemiş siparişi kapat' },
  // After a refund or chargeback found coins already spent (a review's coins_missing): take up to that many from the
  // buyer's balance now. Never more than the review left open, never coins the buyer doesn't have.
  recover: { states: ['refunded', 'chargeback'], label: 'Harcanmış jetonları bakiyeden geri al' },
};

/** The coins a recover action may still take for review `r`. */
export async function recoverable(q, reviewId) {
  const r = (await q.query('SELECT * FROM store_reviews WHERE id = $1', [reviewId])).rows[0];
  if (!r) return { review: null, left: 0 };
  const done = Number((await q.query("SELECT coalesce(sum((result->>'taken')::bigint), 0) AS n FROM store_actions WHERE review_id = $1 AND kind = 'recover' AND status = 'done'", [reviewId])).rows[0].n);
  return { review: r, left: Math.max(0, Number(r.coins_missing) - done) };
}

/** Runs an approved action. Returns its result (stored on the action). */
export async function runAction(a, actor) {
  const o = (await db.query('SELECT * FROM store_orders WHERE id = $1', [a.order_id])).rows[0];
  if (!ACTIONS[a.kind].states.includes(o.status)) throw refuse(409, 'wrong_state', `Sipariş bu işlem için uygun durumda değil (${o.status})`);
  const p = providerNamed(o.provider);
  if (a.kind === 'release') {
    // The provider is asked again: only a payment it still calls paid, for this amount, is credited.
    if (!p) throw refuse(409, 'no_provider', 'Siparişin sağlayıcısı bu sunucuda yok');
    const ev = normalizeEvent(await p.verifyPayment(o));
    if (!ev || ev.status !== 'paid') throw refuse(409, 'not_paid', 'Sağlayıcı bu ödemeyi şu an ödenmiş göstermiyor');
    if (ev.amountKurus !== Number(o.price_kurus) || ev.currency !== o.currency) throw refuse(409, 'amount_mismatch', 'Ödenen tutar siparişle tutmuyor: onaylanamaz, iade edilmeli');
    const { s } = await storeSettings();
    const r = await tx(async (c) => {
      const x = (await c.query('SELECT * FROM store_orders WHERE id = $1 FOR UPDATE', [o.id])).rows[0];
      if (x.status !== 'held') throw refuse(409, 'wrong_state', 'Sipariş artık beklemede değil');
      return paid(c, x, ev, s, 'admin', actor, { release: true });
    });
    if (r.outcome === 'credited') afterCredit(r.order);
    return { outcome: r.outcome };
  }
  if (a.kind === 'credit') {
    const r = await checkOrder(o, 'admin', { actor, reconcile: true });
    if (r.outcome === 'unavailable') throw refuse(503, 'provider_unavailable', 'Sağlayıcıya şu an ulaşılamıyor');
    return { outcome: r.outcome };
  }
  if (a.kind === 'refund') {
    if (!p) throw refuse(409, 'no_provider', 'Siparişin sağlayıcısı bu sunucuda yok');
    const amount = Number(o.paid_kurus ?? o.price_kurus);
    const res = await p.refundPayment(o, { amountKurus: amount, reason: a.reason, idempotencyKey: `refund:${o.id}` });
    if (!res || res.status === 'failed') throw refuse(502, 'refund_failed', 'Sağlayıcı iadeyi yapmadı');
    if (res.status === 'pending') {
      await tx((c) => event(c, o, 'admin', o.status, { refundRequested: res.refundId ?? null }, actor));
      return { outcome: 'refund_pending', refundId: res.refundId ?? null };
    }
    const r = await applyPayment(o.id, { status: 'refunded', refundKurus: amount, paymentId: o.payment_id ?? undefined }, { source: 'admin', actor });
    return { outcome: r.outcome, refundId: res.refundId ?? null };
  }
  if (a.kind === 'refund_external' || a.kind === 'chargeback') {
    const r = await applyPayment(o.id, { status: a.kind === 'chargeback' ? 'chargeback' : 'refunded', paymentId: o.payment_id ?? undefined }, { source: 'admin', actor, external: true });
    return { outcome: r.outcome };
  }
  if (a.kind === 'recover') {
    return tx(async (c) => {
      const x = (await c.query('SELECT * FROM store_orders WHERE id = $1 FOR UPDATE', [o.id])).rows[0];
      const u = (await c.query('SELECT id FROM users WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [x.user_id])).rows[0];
      if (!u) throw refuse(409, 'account_gone', 'Bu hesap artık yok');
      const { review, left } = await recoverable(c, a.review_id);
      if (!review || Number(review.order_id) !== Number(x.id)) throw refuse(409, 'no_review', 'İnceleme kaydı bu siparişe ait değil');
      const have = await paidCoins(c, x.user_id);
      const take = Math.min(Number(a.amount), left, have);
      // The buyer's phone reads its balance again once this commits (live-line.mjs).
      if (take > 0) lineWallet(c, [x.user_id]);
      if (take > 0)
        await spendCoins(c, x.user_id, take, 'Satın alma düzeltmesi: harcanmış jeton geri alındı', `web-recover:${a.id}`, null, {
          actor,
          detail: { webOrder: x.order_no, review: Number(review.id) },
          capped: false,
        });
      await c.query('UPDATE store_reviews SET coins_recovered = coins_recovered + $2 WHERE id = $1', [review.id, take]);
      await event(c, x, 'admin', x.status, { recovered: take, review: Number(review.id) }, actor);
      return { outcome: take > 0 ? 'recovered' : 'nothing', taken: take, asked: Number(a.amount), left: left - take };
    });
  }
  // close: an unpaid order, after asking the provider once more (a payment it has is applied instead).
  if (p) {
    const r = await checkOrder(o, 'admin', { actor, reconcile: true });
    if (r.outcome !== 'already' && r.outcome !== 'ignored' && r.outcome !== 'unavailable') return { outcome: r.outcome };
  }
  return tx(async (c) => {
    const x = (await c.query('SELECT * FROM store_orders WHERE id = $1 FOR UPDATE', [o.id])).rows[0];
    if (x.status !== 'created' && x.status !== 'pending') return { outcome: 'already' };
    await setStatus(c, x, 'admin', 'failed', { fail_reason: 'closed_by_staff' }, { reason: a.reason }, actor);
    return { outcome: 'failed' };
  });
}

// --- The reconcile job -----------------------------------------------------------------------------------------
const EVERY_MS = Number(env.STORE_RECONCILE_MS ?? 60_000);
let timer = null;
let running = false;

/**
 * One round: orders created but never given a payment page fail after 10 minutes; pending ones older than a minute
 * that weren't checked in the last two are asked about (at most 50 a round, oldest check first), for 3 days; old
 * sign-in codes go.
 */
export async function reconcileRound() {
  if (running) return { skipped: true };
  running = true;
  try {
    const stuck = (await db.query("SELECT * FROM store_orders WHERE status = 'created' AND created_at < now() - interval '10 minutes' ORDER BY id LIMIT 50")).rows;
    for (const o of stuck)
      await tx(async (c) => {
        const x = (await c.query('SELECT * FROM store_orders WHERE id = $1 FOR UPDATE', [o.id])).rows[0];
        if (x.status === 'created') await setStatus(c, x, 'reconcile', 'failed', { fail_reason: 'checkout_failed' });
      });
    const due = (
      await db.query(
        `${PLAN_PER_CALL} SELECT * FROM store_orders
          WHERE status = 'pending' AND created_at < now() - interval '1 minute' AND created_at > now() - interval '3 days'
            AND (checked_at IS NULL OR checked_at < now() - interval '2 minutes')
          ORDER BY checked_at NULLS FIRST, id LIMIT 50`,
      )
    ).rows;
    let applied = 0;
    for (const o of due) {
      try {
        const r = await checkOrder(o, 'reconcile');
        if (!['already', 'ignored', 'unavailable'].includes(r.outcome)) applied++;
      } catch (e) {
        console.error('store reconcile', o.order_no, e?.message ?? e);
      }
    }
    // Pending orders nobody could ask about for 3 days: they ended (a late payment still finds them by webhook).
    const old = (await db.query("SELECT id FROM store_orders WHERE status = 'pending' AND created_at <= now() - interval '3 days' ORDER BY id LIMIT 50")).rows;
    for (const o of old) await applyPayment(o.id, { status: 'expired' }, { source: 'reconcile' });
    // Sign-in codes that can't be used any more: their notice's text loses the code, and old ones go.
    await db.query(
      `UPDATE team_notices n SET body = 'Bu giriş kodu artık geçersiz.' FROM store_login_codes c
        WHERE c.notice_id = n.id AND n.body <> 'Bu giriş kodu artık geçersiz.' AND (c.used_at IS NOT NULL OR c.expires_at < now() OR c.tries >= 5)`,
    );
    await db.query("DELETE FROM store_login_codes WHERE created_at < now() - interval '2 days'");
    // The app's links: unused ones go after 2 days, used ones after their session could have ended (their orders keep
    // Google's token).
    await db.query("DELETE FROM store_app_links WHERE (used_at IS NULL AND created_at < now() - interval '2 days') OR created_at < now() - interval '30 days'");
    // Google Play billing choice: what the app's links sold, reported to Google (and refunds).
    const google = await reportExternalRound();
    return { stuck: stuck.length, checked: due.length, applied, expired: old.length, google };
  } finally {
    running = false;
  }
}

export function startStoreJobs() {
  if (timer || !EVERY_MS) return;
  timer = setInterval(() => reconcileRound().catch((e) => console.error('store reconcile round', e?.message ?? e)), EVERY_MS);
  timer.unref();
}
export const stopStoreJobs = () => timer && (clearInterval(timer), (timer = null));
