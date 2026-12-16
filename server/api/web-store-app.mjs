// Jeton Yükle's "Kredi kartı ile satın al" (app/src/app/cuzdan.tsx, docs/WEB_MAGAZA.md §Uygulamadan): the app's way
// into the web store, already signed in, with no code by message.
//
//   GET  /api/wallet/card-store                          → { on }   whether the app may offer it now
//   POST /api/wallet/card-store/link { platform, extToken } → { url, expiresAt }   a one-time link, 10 minutes
//   GET  <store>/app?t=<ticket>                          → 303 to the store, signed in (web-store-pages.mjs)
//
// <store> is the store's address (web-store.mjs storeHome): the website's /magaza through its proxy when
// STORE_PUBLIC_URL has that path, else this server's /store. The old /store/app still works there: it moves on to
// /magaza/app with the ticket (storeMovedTo), a redirect that uses nothing up.
//
// Off unless staff turned it on in the panel (Coins Bank › Ayarlar, the store setting appLinks: a risky change) and
// the store sells now. Google Play's payment rules allow it only through its billing choice program (Türkiye from 31
// Dec 2026, once the app is enrolled in Play Console): so only the Android app asks, and only with the external
// transaction token Play gave it for this link-out (lib/live/billing-choice); its orders carry the token and are
// reported to Google (web-store-google.mjs). The App Store has no such program in Türkiye: an iPhone is refused.
//
// The ticket is 32 random bytes; only its hash is kept. It opens one store session (core.mjs newSession, scope
// 'store', listed in Cihazlarım as "Web mağazası") the first time the browser opens it, then never again: a second
// open, an old link or a shared one goes to the code sign-in. It never carries the person's ID or name.
import crypto from 'node:crypto';

import { HttpError, allow, auth, clientIp, db, env, liveBan, newSession, readJson, sha, STORE_SESSION_DAYS } from './core.mjs';
import { storeCookie, storeUserOrNull } from './web-store-routes.mjs';
import { STORE_ROOT, refuse, storeHome, storeSettings, storeState } from './web-store.mjs';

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

export const storeAppRoutes = {
  async 'GET /api/wallet/card-store'(req) {
    await auth(req);
    return { on: await cardStoreOn(req) };
  },

  async 'POST /api/wallet/card-store/link'(req) {
    const u = await auth(req);
    const b = await readJson(req, 4_000);
    if (!allow(`card-store-link:${u.id}`, LINKS_PER_MIN)) throw refuse(429, 'slow_down', 'Çok sık denedin; biraz sonra tekrar dene');
    if (!(await cardStoreOn(req))) throw refuse(403, 'card_store_off', 'Kredi kartıyla satın alma şu an kapalı');
    if (b.platform !== 'android') throw refuse(403, 'card_store_platform', 'Kredi kartıyla satın alma bu cihazda yok');
    // Google Play's billing choice: no token, no link (a plain link out is against Play's rules).
    if (typeof b.extToken !== 'string' || !EXT_TOKEN.test(b.extToken)) throw new HttpError(400, 'Google Play onayı eksik; tekrar dene');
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
