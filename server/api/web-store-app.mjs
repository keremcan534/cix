// Jeton Yükle's "Kredi kartı" tab (app/src/app/cuzdan.tsx, docs/WEB_MAGAZA.md §Uygulamadan): the web store's packages
// sold in the app and paid by card in a window of the app itself (owners, 30 Dec 2026: "kimseyi uygulama dışına
// göndermeyelim").
//
//   GET  /api/wallet/card-store?inApp=1     → { on, packages, custom, legal }   what the tab shows; { on: false } when off
//   POST /api/wallet/card-store/order       → { no, checkoutUrl, returnPath }   an order, and its payment page
//   GET  /api/wallet/card-store/order?no=   → { order }                         how it went (the provider is asked)
//
// Apps before the tab (1.2.7 to 1.2.12) ask without inApp and would open the phone's browser: they are told
// { on: false }, so nobody is sent out of the app. The link they would ask for still works for whoever has one:
//
//   POST /api/wallet/card-store/link { platform, extToken } → { url, expiresAt }   a one-time link, 10 minutes
//   GET  <store>/app?t=<ticket>                             → 303 to the store, signed in (web-store-pages.mjs)
//
// <store> is the store's address (web-store.mjs storeHome): the website's /magaza through its proxy when
// STORE_PUBLIC_URL has that path, else this server's /store. The old /store/app still works there: it moves on to
// /magaza/app with the ticket (storeMovedTo), a redirect that uses nothing up.
//
// Off unless staff turned it on in the panel (Coins Bank › Ayarlar, the store setting appLinks: a risky change) and
// the store sells now. Google Play's payment rules allow it only through its billing choice program (Türkiye from 31
// Dec 2026, once the app is enrolled in Play Console): so only the Android app asks, and only with the external
// transaction token Play gave it for this purchase (lib/live/billing-choice); its orders carry the token and are
// reported to Google (web-store-google.mjs). The App Store has no such program in Türkiye: an iPhone is refused, except
// the build the owners sign themselves and give out on their own site (owners, 31 Dec 2026; .github/workflows/ios.yml),
// which sends `build: 'direct'`: no store stands behind it, so there is no token to ask for and nothing to report.
//
// The price, the limits, the risk checks and the crediting are the web store's own (web-store.mjs createOrder): the app
// sends the package as it showed it, and a moved price is a 409 price_changed.
//
// The ticket is 32 random bytes; only its hash is kept. It opens one store session (core.mjs newSession, scope
// 'store', listed in Cihazlarım as "Web mağazası") the first time the browser opens it, then never again: a second
// open, an old link or a shared one goes to the code sign-in. It never carries the person's ID or name.
import crypto from 'node:crypto';

import { HttpError, allow, auth, clientIp, db, env, liveBan, newSession, readJson, sha, STORE_SESSION_DAYS } from './core.mjs';
import { popularCoins } from './pack-popular.mjs';
import { storeCookie, storeUserOrNull } from './web-store-routes.mjs';
import { ORDER_NO } from './web-store-rules.mjs';
import { STORE_ROOT, activePackages, checkOrder, createOrder, customView, orderView, packageView, refuse, storeHome, storeSettings, storeState } from './web-store.mjs';

const TICKET_MIN = 10;
const TICKET = /^[A-Za-z0-9_-]{43}$/;
/** Google's external transaction token: opaque, printable. */
const EXT_TOKEN = /^[A-Za-z0-9._~+/=:-]{10,2000}$/;
/** Links one account may ask for a minute. */
const LINKS_PER_MIN = Number(env.RATE_CARD_STORE_LINKS ?? 6);

/** Whether the app may offer the store now: the panel's switch, a store that sells, and its address known. */
export async function cardStoreOn(req) {
  const { s } = await storeSettings();
  return s.appLinks && storeState(s, req).open && !!storeHome(req);
}

/**
 * The refusals every card purchase from the app begins with: off, not Android, no token from Play. `direct`: this route
 * also takes the owners' own iPhone build. Returns Play's token, null for that build (one it sends is not kept).
 */
async function cardAsk(req, u, b, { direct = false } = {}) {
  if (!allow(`card-store-link:${u.id}`, LINKS_PER_MIN)) throw refuse(429, 'slow_down', 'Çok sık denedin; biraz sonra tekrar dene');
  if (!(await cardStoreOn(req))) throw refuse(403, 'card_store_off', 'Kredi kartıyla satın alma şu an kapalı');
  if (direct && b.platform === 'ios' && b.build === 'direct') return null;
  if (b.platform !== 'android') throw refuse(403, 'card_store_platform', 'Kredi kartıyla satın alma bu cihazda yok');
  // Google Play's billing choice: no token, no payment outside Play (it is against Play's rules).
  if (typeof b.extToken !== 'string' || !EXT_TOKEN.test(b.extToken)) throw new HttpError(400, 'Google Play onayı eksik; tekrar dene');
  return b.extToken;
}

export const storeAppRoutes = {
  async 'GET /api/wallet/card-store'(req, url) {
    await auth(req);
    if (url.searchParams.get('inApp') !== '1' || !(await cardStoreOn(req))) return { on: false };
    const { s } = await storeSettings();
    const home = storeHome(req);
    const onSale = await activePackages();
    const popular = await popularCoins(onSale.map((p) => Number(p.coins)));
    return {
      on: true,
      packages: onSale.filter((p) => Number(p.price_kurus) <= s.limits.orderMaxKurus).map((p) => ({ ...packageView(p), ...(popular.has(Number(p.coins)) ? { popular: true } : {}) })),
      custom: customView(s),
      // The terms a purchase accepts: the version goes back with the order, the pages open in the app's own window.
      legal: { version: s.legal.version, termsUrl: `${home}/legal/kosullar`, saleUrl: `${home}/legal/mesafeli-satis` },
    };
  },

  async 'POST /api/wallet/card-store/order'(req) {
    const u = await auth(req);
    const b = await readJson(req, 4_000);
    const extToken = await cardAsk(req, u, b, { direct: true });
    // "Kartla öde" under the sentence that names both is the consent; the app sends the version it showed.
    const consent = { terms: b.accepted === true, instant: b.accepted === true, version: b.legalVersion };
    const order = { package: b.package, coins: b.coins, bonusCoins: b.bonusCoins, priceKurus: b.priceKurus, currency: b.currency, idem: b.idem, lang: b.lang, consent };
    const r = await createOrder(u, order, { req, ip: clientIp(req), userAgent: String(req.headers['user-agent'] ?? '').slice(0, 200), extToken, channel: extToken ? 'android' : 'iphone' });
    if (!r.checkoutUrl && r.order.status === 'created') throw refuse(409, 'order_opening', 'Ödeme sayfası hazırlanıyor; birkaç saniye sonra tekrar dene');
    if (!r.checkoutUrl) throw refuse(409, 'order_closed', 'Bu ödeme artık açık değil; tekrar dene');
    return { no: r.order.no, checkoutUrl: r.checkoutUrl, returnPath: `/order/${r.order.no}` };
  },

  async 'GET /api/wallet/card-store/order'(req, url) {
    const u = await auth(req);
    const no = url.searchParams.get('no') ?? '';
    if (!ORDER_NO.test(no)) throw new HttpError(400, 'Geçersiz sipariş numarası');
    const read = async () => (await db.query('SELECT * FROM store_orders WHERE order_no = $1 AND user_id = $2', [no, u.id])).rows[0];
    let o = await read();
    if (!o) throw new HttpError(404, 'Sipariş bulunamadı');
    // As the store's own return page does: the provider is asked, at most every 5 seconds an order.
    if ((o.status === 'pending' || o.status === 'created') && o.provider_ref && (!o.checked_at || Date.now() - new Date(o.checked_at).getTime() > 5_000) && allow(`store-check:${u.id}`, 30)) {
      await checkOrder(o, 'verify');
      o = await read();
    }
    const v = orderView(o);
    return { order: { no: v.no, status: v.status, coins: v.coins, bonusCoins: v.bonusCoins } };
  },

  async 'POST /api/wallet/card-store/link'(req) {
    const u = await auth(req);
    const b = await readJson(req, 4_000);
    await cardAsk(req, u, b);
    if (await liveBan(db, u.id, [])) throw refuse(403, 'account_banned', 'Bu hesap kısıtlı olduğu için mağazaya giriş yapılamıyor');
    const ticket = crypto.randomBytes(32).toString('base64url');
    const row = (
      await db.query(
        `INSERT INTO store_app_links (user_id, ticket_hash, platform, ext_token, ip, expires_at) VALUES ($1, $2, $3, $4, $5, now() + make_interval(mins => $6)) RETURNING expires_at`,
        [u.id, sha(`store-app:${ticket}`), b.platform, b.extToken, clientIp(req), TICKET_MIN],
      )
    ).rows[0];
    return { url: `${storeHome(req)}/app?t=${ticket}`, expiresAt: row.expires_at };
  },
};

/**
 * GET <root>/app?t=: the app's link opened in the browser, under the store's root (/store, or /magaza through the
 * website's proxy). A good ticket signs the browser in to the store as its person (keeping a session of theirs already
 * there) and goes on to the store's home under the same root without the ticket in the address; any other goes to the
 * code sign-in. A HEAD (a link preview) uses nothing up. The cookie is for the root's path, as the sign-in's is.
 */
export async function openFromApp(req, res, url, root = STORE_ROOT) {
  const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };
  const go = (to) => res.writeHead(303, { ...headers, Location: to }).end();
  if (root !== STORE_ROOT) req.storeRoot = root;
  const t = url.searchParams.get('t') ?? '';
  if (req.method !== 'GET' || !TICKET.test(t)) return go(`${root}/login`);
  const link = (await db.query('UPDATE store_app_links SET used_at = now() WHERE ticket_hash = $1 AND used_at IS NULL AND expires_at > now() RETURNING *', [sha(`store-app:${t}`)])).rows[0];
  if (!link) return go(`${root}/login`);
  const u = (await db.query('SELECT id FROM users WHERE id = $1 AND deleted_at IS NULL', [link.user_id])).rows[0];
  if (!u || (await liveBan(db, u.id, []))) return go(`${root}/login`);
  const here = await storeUserOrNull(req);
  let hash = here?.id === u.id ? here.session_hash : null;
  if (!hash) {
    // Someone else's store session in this browser ends: the link is for the person who tapped it.
    if (here) await db.query("DELETE FROM sessions WHERE token_hash = $1 AND scope = 'store'", [here.session_hash]);
    const token = await newSession(u.id, 'Web mağazası', { scope: 'store' });
    hash = sha(token);
    headers['Set-Cookie'] = storeCookie(req, token, STORE_SESSION_DAYS * 86_400);
  }
  await db.query('UPDATE store_app_links SET session_hash = $2 WHERE id = $1', [link.id, hash]);
  return go(root);
}
