// Remote control of the app (docs/SUNUCU.md, "Hata izleme ve acil durum"): the minimum app version, an update
// link, a notice banner, and a kill switch per feature. They come from .env (changing it needs only
// `docker compose up -d api`) and from the live settings the owner changes in the admin panel
// (live-settings.mjs): a feature is off when either switches it off, and the live notice and minimum version
// replace .env's.
//
//   GET /api/config (public, cacheable 30 s) → { minVersion, updateUrl, notice, roomRules, adminSite, videoSeats, featuresOff, luckyGifts?, games?, integrity?, v, signIn, verify }
//     v: the catalog's version, as GET /api/catalog's (catalog-version.mjs); the app reloads the catalog when it changes.
//
//   APP_MIN_VERSION  e.g. 1.0.3: older apps show a blocking "Güncelleme gerekli" screen
//   APP_UPDATE_URL   where that screen sends people (store page or APK download), https only
//   APP_UPDATE_URL_IOS  the same for iPhones (the App Store page); without it an iPhone isn't held by the minimum
//                    (the app checks this from 1.2.3 on; 1.2.1 and 1.2.2 don't, so the server leaves it out: isIphone)
//   APP_NOTICE       a short banner text shown in the app (empty = none)
//   FEATURES_OFF     comma list of FEATURES, e.g. gifts,topup; the live settings can't switch these back on
//
// A switched-off feature is refused here as well, not only hidden in the app: the request handler calls
// gate() before the route, so an old app (or a script) can't use it either. The money routes are listed in
// ROUTES; reads stay open so balances and history still show. The admin routes are in none, so a switch can't
// lock the owner out. assertOn() is for code that needs to check a feature inside a handler.
import { HttpError, env } from './core.mjs';
import { catalogV } from './catalog-version.mjs';
import { FEATURES, OFF_MESSAGE, configOf, listOf } from './live-registry.mjs';
import { live } from './live-settings.mjs';
import { mailProvidersOf } from './mail.mjs';

export { FEATURES, OFF_MESSAGE, configOf };

/** "METHOD /path" → the features that turn it off. */
export const ROUTES = {
  'POST /api/gifts/send': ['gifts'],
  // Çantam (backpack.mjs): a free gift is still a gift.
  'POST /api/backpack/send': ['gifts'],
  'POST /api/wallet/gift': ['gifts'],
  'POST /api/wallet/purchase': ['purchases'],
  // Abonelik (vip.mjs) is bought through the same stores.
  'POST /api/vip/subscribe': ['purchases'],
  'POST /api/wallet/test-topup': ['topup'],
  'POST /api/wallet/exchange': ['exchange'],
  'POST /api/jeton/transfer': ['jeton'],
  'POST /api/jeton/sell-diamonds': ['jeton', 'exchange'],
  // An agency's earnings to a Jeton Noktası (agency.mjs payouts/bank): the same sale, from the agency's account.
  'POST /api/agency/payouts/bank': ['jeton', 'exchange'],
  'POST /api/admin/jeton/wholesale': ['jeton'],
  // New requests only: cancelling, the list and the owner's decision stay open, so held diamonds can come back.
  'POST /api/wallet/withdraw': ['withdraw'],
  'POST /api/shop/buy': ['shop'],
  // Mağaza hediyesi (economy.mjs): a buy for someone else, stopped with the buys.
  'POST /api/shop/gift': ['shop'],
  // İlişki (Faz 6): Merkez's writes. A Çift proposal checks it in bonds.mjs (the route carries every bond kind); ending
  // a relationship, its settings and every read stay open.
  'POST /api/relationships/visit': ['iliski'],
  'POST /api/relationships/memories': ['iliski'],
  'POST /api/relationships/memories/approve': ['iliski'],
  'POST /api/relationships/profile': ['iliski'],
  'POST /api/relationships/profile/answer': ['iliski'],
  'POST /api/wallet/spend': ['shop'],
  'POST /api/messages': ['dm'],
  // Yakındakiler (nearby.mjs): no new location; deleting it and the list (by city then) stay open.
  'POST /api/me/nearby/location': ['nearby'],
  // New calls and matches; a live one can still be answered, charged and ended.
  'POST /api/calls': ['dm'],
  'POST /api/match/join': ['dm'],
  'POST /api/match/accept': ['dm'],
  'POST /api/rooms': ['rooms'],
  'POST /api/events': ['rooms'],
  'POST /api/events/edit': ['rooms'],
  'POST /api/events/start': ['rooms'],
  'POST /api/events/reserve': ['rooms'],
  // A paid room animation (room-fx.mjs) is a gift to the room.
  'POST /api/rooms/animation': ['gifts'],
  // The voice token: without it nobody joins a room.
  'GET /token': ['rooms'],
};

const CONFIG = configOf(env);
const ENV_OFF = new Set(CONFIG.featuresOff);

// --- Sign-in and phone-check methods (auth.mjs, mail.mjs, whatsapp.mjs): what the app may offer ---------------
//   signIn: { dev, google, apple, email, phone, password }   the welcome screen's buttons (development sign-in only on test servers)
//   verify: { sms, whatsapp }               how Ayarlar can check a phone number
// The SMS cap per hour is a live setting (otp_global_per_hour); `cap` is the one in effect, .env's when not given.
/** WhatsApp phone check: on with our number and the Meta app secret (whatsapp.mjs). */
export const whatsappOnOf = (e = env) => !!String(e.WHATSAPP_NUMBER ?? '').replace(/\D/g, '') && !!String(e.WHATSAPP_APP_SECRET ?? '').trim();
/** OTP_GLOBAL_PER_HOUR: SMS codes per hour over everyone; empty or invalid = 300, 0 = no SMS at all. */
export function smsPerHourOf(e = env) {
  const v = String(e.OTP_GLOBAL_PER_HOUR ?? '').trim();
  const n = v === '' ? 300 : Number(v);
  return Number.isSafeInteger(n) && n >= 0 ? n : 300;
}
/** SMS codes can go out: a provider is set (SMS_PROVIDER) and the hourly cap is not 0. */
export const smsOnOf = (e = env, cap = smsPerHourOf(e)) => ['netgsm', 'twilio', 'twilio-verify', 'log'].includes(e.SMS_PROVIDER ?? '') && cap > 0;
/** Signing in with a phone number by SMS: only with PHONE_SIGN_IN=1 as well (a checked phone is otherwise just a badge). */
export const phoneSignInOf = (e = env, cap = smsPerHourOf(e)) => e.PHONE_SIGN_IN === '1' && smsOnOf(e, cap);
export function signInOf(e = env, cap = smsPerHourOf(e)) {
  return {
    signIn: { dev: e.ALLOW_DEV_AUTH === '1', google: listOf(e.GOOGLE_CLIENT_IDS).length > 0, apple: listOf(e.APPLE_CLIENT_IDS).length > 0, email: mailProvidersOf(e).length > 0, phone: phoneSignInOf(e, cap), password: true },
    verify: { sms: smsOnOf(e, cap), whatsapp: whatsappOnOf(e) },
  };
}
{
  const unknown = listOf(env.FEATURES_OFF).filter((f) => !FEATURES.includes(f));
  if (unknown.length) console.warn(`FEATURES_OFF: unknown ${unknown.join(', ')} (known: ${FEATURES.join(', ')})`);
  if (String(env.APP_MIN_VERSION ?? '').trim() && !CONFIG.minVersion) console.warn('APP_MIN_VERSION ignored: use digits like 1.0.3');
  if (ENV_OFF.size) console.log(`features off: ${[...ENV_OFF].join(', ')}`);
}

/**
 * Emülatör engeli › Play Integrity is asked for (device-env.mjs): Canlı ayarlar integrity_on and a service account to
 * decode the tokens with (the Play purchases one). Here, not in device-env.mjs, so this light module stays light.
 */
export const integrityOn = (s = live(), e = env) => Number(s.integrityOn) === 1 && !!e.GOOGLE_SERVICE_ACCOUNT;
/** Sıfırlanan telefon (device-marks.mjs): the mark Google keeps for a banned Android, Apple for a banned iPhone. */
export const androidMarkOn = (s = live(), e = env) => Number(s.androidMarkOn) === 1 && !!e.GOOGLE_SERVICE_ACCOUNT;
export const iosMarkOn = (s = live(), e = env) => Number(s.iosMarkOn) === 1 && !!(e.DEVICECHECK_KEY_B64 && e.DEVICECHECK_KEY_ID && e.APNS_TEAM_ID);

const off = (name) => ENV_OFF.has(name) || live().featuresOff.has(name);

export const isOn = (name) => !off(name);

/**
 * Inside a handler: a 503 with the Turkish message when `name` is switched off. The body also names it (`code:
 * 'feature_off'`, `feature`; added Dec 2026, an older app reads only `error`): a 503 is otherwise a lost answer to the
 * app (the request may have gone through), and this one is refused before anything ran.
 */
export function assertOn(name) {
  if (off(name)) throw Object.assign(new HttpError(503, OFF_MESSAGE), { feature: name, extra: { code: 'feature_off', feature: name } });
}

/** Called by the request handler before every route: refuses the routes of a switched-off feature. */
export function gate(method, path) {
  for (const f of ROUTES[`${method} ${path}`] ?? []) assertOn(f);
}

/** Cache-Control for the public config: phones may reuse it for 30 seconds. */
export const CONFIG_CACHE = 'public, max-age=30';

/** An iPhone's own request: iOS names its network library (Android's app is okhttp). For the config and Şanslı (lucky.mjs). */
export const isIphone = (req) => /\b(CFNetwork|Darwin|iPhone|iPad)\b/.test(String(req.headers['user-agent'] ?? ''));

export const configRoutes = {
  async 'GET /api/config'(req) {
    const s = live();
    const iphone = isIphone(req);
    // An iPhone with no App Store page to go to would be locked out for good, so it hears of no minimum; with one,
    // its older apps (they open updateUrl) go there too, not to Google Play.
    const minVersion = iphone && !CONFIG.updateUrlIos ? null : s.minVersion;
    const updateUrl = (iphone && CONFIG.updateUrlIos) || CONFIG.updateUrl;
    // .env's switched-off features first, in .env's order, then the live ones.
    // roomRules: the SimilarClub notice on entering a room (Canlı ayarlar › Odalar); an older app ignores it.
    // videoSeats: the Video layouts' camera seats are open (room_video_on); off, the app shows them as Yakında.
    // adminSite: the staff's Yönetim is on the web (Canlı ayarlar › Yönetim sitesi); null keeps it in the app.
    // luckyGifts: Şanslı hediye is on (Canlı ayarlar › Şanslı hediye, lucky.mjs); only then, so an app that reads no
    // such field (or a server without it) shows nothing of it; never on an iPhone (lucky.mjs luckyFor). games: the API games are on (Canlı ayarlar › API
    // oyunları games_on, game-providers.mjs), the same way. integrity: Android sign-ins ask Play for a token
    // (Canlı ayarlar › Cihaz güvenliği integrity_on with a service account, device-env.mjs); an older app ignores it.
    // mark: sign-ins and app starts bring the phone's token for the ban mark (device-marks.mjs), Apple's or Google's.
    return { minVersion, updateUrl, updateUrlIos: CONFIG.updateUrlIos, notice: s.notice, roomRules: s.roomRulesNotice, adminSite: s.adminSite, videoSeats: !!s.roomVideoOn, featuresOff: [...new Set([...CONFIG.featuresOff, ...s.featuresOff])], ...(s.luckyGiftsOn && !iphone ? { luckyGifts: true } : {}), ...(s.gamesOn ? { games: true } : {}), ...(integrityOn(s) ? { integrity: true } : {}), ...((iphone ? iosMarkOn(s) : androidMarkOn(s)) ? { mark: true } : {}), v: catalogV(s), ...signInOf(env, s.otpPerHour) };
  },
};
