// Client for the Similar Club API on our server (server/api, docs/SUNUCU.md): sign-in, the server wallet,
// gifts, rankings, store purchases, push registration, uploads and voice tokens. Active when
// EXPO_PUBLIC_API_URL is set; otherwise apiEnabled() is false and the app keeps its local prototype state.
//
// Sign-in: a random device key is created once and kept on the device; the server knows only its hash. The
// session it returns is kept too, so the app stays signed in. Phone sign-in (otpStart / otpVerify) keeps the
// device's development account and wallet when it is used for the first time. Google sign-in (googleSignIn,
// lib/live/account), Apple sign-in on the iPhone (appleSignIn) and e-mail sign-in (emailStart / emailVerify) do the same; after any of them, an ended
// session asks the person to sign in again instead of using the device key.
//
// Sanctions (server/api/sanctions.mjs, lib/sanctions): every sign-in sends this phone's device signals
// (lib/device-info). A banned account or device gets 403 with code account_banned / device_banned and a one-day
// appeal session that can only read its sanctions and appeal; onBlocked() hears it and the app shows the ban.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getRandomBytes } from 'expo-crypto';

import type { RoomBackground } from '@/data/catalog';
import type { CardFrom } from '@/lib/card-choice';
import { cardShopOf, type CardOrder, type CardPick } from '@/lib/card-pay';
import { noteContactStrike, type ContactStrike } from '@/lib/contact-filter';
import type { SignInWay } from '@/lib/delete-wait';
import { integrityFor, markToken } from '@/lib/device-check';
import { proofDue } from '@/lib/device-check-core';
import type { IntegrityField } from '@/lib/device-check-core';
import { deviceInfo, type DeviceInfo } from '@/lib/device-info';
import { parseHereRoom, takeVia } from '@/lib/follow-room';
import type { GiftBatch } from '@/lib/gift-batch';
import { LANG } from '@/lib/i18n';
import { forgetRoomPassword, roomPassword } from '@/lib/live/room-password';
import { parseLookup } from '@/lib/public-no';
import type { MediaLimits, MediaRight } from '@/lib/rank-media';

/**
 * wealthXp: Cömertlik points, charmXp: Yankı points, only in GET /api/me (the server's counts, server/api/wheel.mjs
 * wealthPoints and wallet.mjs charmPoints). vipSubUntil: the Abonelik's end while it runs, else null (server/api/vip.mjs;
 * missing from an older server).
 */
export type ServerUser = {
  id: string; name: string; coins: number; diamonds: number; createdAt: string; phone?: string | null; svipXp?: number; wealthXp?: number; charmXp?: number;
  vipSubUntil?: string | null;
  /** The person's ID in the app (12 digits, server/api/public-no.mjs); the account's server id above is never shown. */
  publicNo?: string | null;
  // Only in GET/PATCH /api/me and the sign-in and add-address answers; wallet answers leave them out.
  email?: string | null; identities?: string[]; phoneVerified?: boolean;
  /** The account has a password (docs/SIFRE.md); an older server sends none. */
  hasPassword?: boolean;
};
export type ServerLedgerRow = { id: number; currency: 'coin' | 'diamond'; amount: number; balance: number; reason: string; /** The reason in the phone's language. */ reasonShown?: string; ref: string; counterparty: string | null; created_at: string };

const BASE = process.env.EXPO_PUBLIC_API_URL ?? '';
const DEVICE_KEY = 'similarclub:device-key';
const PROOF_KEY = 'similarclub:device-proof';
const SESSION_KEY = 'similarclub:api-session';
/** How this device signed in: 'google', 'apple', 'email', 'phone' or 'password' (none for the development account). */
const PROVIDER_KEY = 'similarclub:sign-in';

export const apiEnabled = () => !!BASE;
/** What the server sends with a sanction refusal (403 code muted / account_banned / device_banned). */
export type SanctionView = {
  id: number;
  type: 'mute_room_text' | 'mute_room_voice' | 'mute_global_text' | 'mute_global_voice' | 'mute_all' | 'account_ban' | 'device_ban';
  label: string;
  restricts: ('room_text' | 'room_voice' | 'dm' | 'call' | 'account' | 'device')[];
  roomId: string | null;
  reasonCode: string;
  reason: string;
  reasonText: string;
  startAt: string;
  endAt: string | null;
  permanent: boolean;
  appliedBy: string;
  status: string;
  appeal?: string | null;
};
export type SanctionCode = 'muted' | 'account_banned' | 'device_banned';
export type ErrorData = {
  error?: string;
  /** The refusal's Turkish words when `error` is in the phone's language (server/api/i18n.mjs). */
  errorTr?: string;
  code?: SanctionCode | string;
  sanction?: SanctionView;
  serverNow?: string;
  appealSession?: string;
  /** Çevir, 409 rate_changed: the server's rate now and what the same diamonds give at it (check before use). */
  usdTry?: unknown;
  coinValueTl?: unknown;
  diamondsPerUsd?: unknown;
  coins?: unknown;
  /** Canlı ayarlar, 409 stale: the settings version now; 409 confirm_needed: the preview to confirm. */
  v?: number;
  preview?: LivePreviewLine[];
  /** 409 device_has_account: how the account already on this phone signs in ('email' | 'google' | 'apple' | 'phone'). */
  method?: string;
  /** 403 delete_pending: a waiting account's day, the server's clock and the one-use key (lib/delete-wait). */
  eraseAt?: unknown;
  restoreToken?: unknown;
  /** 409 price_changed: the price now (check before use: movedPrice). */
  price?: unknown;
};
// Plain fields, not constructor parameter properties: Node's type stripping (the unit tests) can't run those.
export class ApiError extends Error {
  readonly status: number;
  readonly data: ErrorData;
  constructor(status: number, message: string, data: ErrorData = {}) {
    super(message);
    this.status = status;
    this.data = data;
  }
}
/** A refusal's words as the server wrote them, in Turkish whatever the phone's language: for code that looks into them. */
export const rawMessage = (e: unknown) => (e instanceof ApiError && e.data.errorTr) || (e instanceof Error ? e.message : '');
/**
 * The price now when the server refused a price this screen showed (409 price_changed: nothing was taken), else
 * undefined (another refusal, or a malformed answer).
 */
export function movedPrice(e: unknown): number | undefined {
  if (!(e instanceof ApiError) || e.status !== 409 || e.data.code !== 'price_changed') return undefined;
  const p = e.data.price;
  return typeof p === 'number' && Number.isSafeInteger(p) && p >= 0 ? p : undefined;
}
export type Block = { code: 'account_banned' | 'device_banned'; sanction: SanctionView; serverNow: string; appealSession: string | null };
let blockListener: (b: Block) => void = () => {};
/** The app's ban screen (lib/sanctions) hears every account / device ban refusal here. */
export const onBlocked = (fn: (b: Block) => void) => (blockListener = fn);
/** A Google, e-mail or phone account's session ended: the person signs in again (no silent device account). */
export class SignInAgain extends ApiError {
  constructor() {
    super(401, 'Oturumun sona erdi. Devam etmek için yeniden giriş yap.');
  }
}
/**
 * Tek cihaz (server/api/single-device.mjs): the account signed in on another phone, which ended this one's session
 * (401 signed_in_elsewhere, or 'signed_out' on the live line). Never signed in again by itself: a device account
 * would then end the other phone's session in turn, back and forth.
 */
export class SignedInElsewhere extends SignInAgain {
  constructor() {
    super();
    this.message = 'Hesabına başka bir cihazdan giriş yapıldı. Devam etmek için yeniden giriş yap.';
  }
}
/** The live line said this session was ended by a sign-in elsewhere: the saved session goes (lib/live/sync). */
export async function endedElsewhere() {
  await forgetSession('elsewhere');
}
const provider = () => AsyncStorage.getItem(PROVIDER_KEY);
const viaGoogle = async () => (await provider()) === 'google';
/** Signed in with an account of its own (Google, Apple, e-mail, phone, password), not this device's key. */
const viaAccount = async () => ['google', 'apple', 'email', 'phone', 'password'].includes((await provider()) ?? '');
/**
 * The server refused this device's sign-in (POST /api/auth/dev) because it is off there (a launch server without
 * ALLOW_DEV_AUTH): 403 dev_auth_off, or a 403 without a ban code from an older server. Not a ban (that has its code).
 */
const devAuthOff = (e: unknown) => e instanceof ApiError && e.status === 403 && (e.data.code === 'dev_auth_off' || !e.data.code);
/**
 * A device account whose session ended where device sign-in is off can't get a new one: like an account's ended
 * session, the person signs in again (SignInAgain), instead of the app retrying a refused sign-in for ever.
 */
async function signInAgainIfOff(e: unknown): Promise<never> {
  if (!devAuthOff(e)) throw e;
  await forgetSession('over');
  throw new SignInAgain();
}

// expo-crypto, not the global `crypto`: Android's JavaScript engine (Hermes) has no crypto.getRandomValues,
// so sign-up and every wallet request id would fail on the phone.
const randomId = (bytes: number) => Array.from(getRandomBytes(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
/** Request id for a wallet change; sending the same id again is applied once by the server. */
export const newRef = () => randomId(12);

let session: string | null = null;
let signingIn: Promise<ServerUser> | null = null;
/** The name the last sign-in used (a call refused for having no session signs in with it once); null after logout. */
let lastName: string | null = null;

// The saved session is read once per app start, and every call waits for that read: on a cold start (a room
// link, a reload inside a screen) the first requests would otherwise go out without it and get 401.
let restored = false;
/** A sign-in, sign-out or ended session since the start: the saved copy no longer counts. */
let sessionChanged = false;
let restoring: Promise<void> | null = null;
function restoreSession() {
  restoring ??= AsyncStorage.getItem(SESSION_KEY)
    .then(
      (saved) => {
        if (saved && !sessionChanged) session ??= saved;
      },
      () => {},
    )
    .finally(() => (restored = true));
  return restoring;
}
/**
 * Why there is no session although nobody signed out: it ended while the app was open ('elsewhere': by a sign-in on
 * another phone; 'over': this device can't renew it by itself). Only one call gets the 401 that says so, often a room's or a chat's poll that swallows it; every
 * later one goes out without a session, and must say the same instead of a bare "Giriş gerekli", or the app would stay
 * "signed in" with nothing working until it is restarted (lib/live/sync acts on SignInAgain). Null after a sign-in, a
 * sign-out or a ban.
 */
let lost: 'ended' | 'over' | 'elsewhere' | null = null;
const setSession = (s: string | null, why: typeof lost = null) => {
  session = s;
  sessionChanged = true;
  lost = why;
};

/**
 * A call that went out without a session got 401: waits for the sign-in under way, or, when this app start has
 * had no session at all yet (the first sign-in failed, e.g. no network), signs in once with the last name. Not
 * after a sign-out, a ban or an ended session: those are handled where they happen. true: there is a session now,
 * so the call can be sent again.
 */
async function signedInNow() {
  try {
    if (signingIn) await signingIn;
    else if (!session && !sessionChanged && lastName !== null) await ensureSignedIn(lastName);
  } catch {
    // The sign-in itself failed: the call keeps its own 401.
  }
  return !!session;
}

const TIMEOUT_MS = 15_000;

/**
 * One request. It gives up after 15 s (a phone network can otherwise hang a request forever, leaving a screen
 * busy), its answer's words included: headers can arrive and the rest never. A 401 on a signed-in call means the
 * session ended (expired, signed out elsewhere, server reset): the session is dropped, the device signs in again once
 * with its key, and the request is sent once more.
 *
 * Before sending it waits for the saved session (restoreSession) and for a sign-in under way, so it carries the
 * session; one that still went out without a session and got 401 is sent again once the sign-in is done.
 * `inSignIn`: a call made by the sign-in itself (it must not wait for itself).
 */
async function call<T>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: object, retried = false, inSignIn = false): Promise<T> {
  if (!BASE) throw new ApiError(0, 'Sunucu adresi ayarlı değil');
  const signedRoute = !path.startsWith('/api/auth/');
  if (!restored) await restoreSession();
  // `retried` also marks a call with an appeal session (withSession), which must not wait for a normal sign-in.
  if (signedRoute && !inSignIn && !retried && signingIn) await signingIn.catch(() => {});
  const ctrl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Raced, not only aborted: whatever a platform's fetch does with an abort once the headers are in, this gives up.
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      ctrl.abort();
      reject(new Error('late'));
    }, TIMEOUT_MS);
  });
  late.catch(() => {});
  const sent = session;
  let res: Response;
  let data;
  try {
    res = await Promise.race([
      fetch(`${BASE}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', ...(LANG !== 'tr' && { 'X-App-Lang': LANG }), ...(sent ? { Authorization: `Bearer ${sent}` } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: ctrl.signal,
      }),
      late,
    ]);
    try {
      const text = await Promise.race([res.text(), late]);
      data = text ? JSON.parse(text) : {};
    } catch (e) {
      // A success whose words were cut off (or a Wi-Fi's own sign-in page) is no answer: the server may have done it,
      // so a money request keeps its ref (lib/live once). A refusal is told by its status.
      if (res.ok) throw e;
      data = {};
    }
  } catch {
    if (ctrl.signal.aborted) throw new ApiError(0, 'Bağlantı zaman aşımına uğradı. İnternetini kontrol edip tekrar dene.');
    throw new ApiError(0, 'Sunucuya ulaşılamadı. İnternetini kontrol edip tekrar dene.');
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 401 && sent && data.code === 'signed_in_elsewhere') {
    if (session === sent) await forgetSession('elsewhere');
    throw new SignedInElsewhere();
  }
  if (res.status === 401 && sent && !retried && signedRoute) {
    if (session === sent) await forgetSession('ended');
    await reSignIn();
    return call<T>(method, path, body, true);
  }
  if (res.status === 401 && !sent && !retried && !inSignIn && signedRoute) {
    if (await signedInNow()) return call<T>(method, path, body, true);
    if (lost === 'elsewhere') throw new SignedInElsewhere();
    if (lost === 'over') throw new SignInAgain();
    if (lost === 'ended') {
      await reSignIn();
      return call<T>(method, path, body, true);
    }
  }
  if (!res.ok) {
    if (res.status === 403 && (data.code === 'account_banned' || data.code === 'device_banned') && data.sanction) {
      // The server already ended the session; keep only the appeal session it gave.
      if (session === sent) await forgetSession();
      blockListener({ code: data.code, sanction: data.sanction, serverNow: data.serverNow ?? new Date().toISOString(), appealSession: data.appealSession ?? null });
    }
    // Emülatör engeli on a signed-in call (POST /api/devices/register): the server ended this session.
    if (res.status === 403 && data.code === 'emulator_blocked' && sent && session === sent) await forgetSession();
    // Contact details refused: how many tries are left before the automatic mute, or that it began (lib/contact-filter).
    if (res.status === 400 && data.code === 'contact_blocked') noteContactStrike(data);
    throw new ApiError(res.status, data.error ?? `Sunucu hatası (${res.status})`, data);
  }
  return data as T;
}

async function forgetSession(why: typeof lost = null) {
  setSession(null, why);
  await AsyncStorage.removeItem(SESSION_KEY);
}

/** A new session with this device's key (shared by calls that hit a 401 at the same time). */
let reSigning: Promise<void> | null = null;
function reSignIn() {
  reSigning ??= (async () => {
    if (session) return; // another call already signed in again
    if (await viaAccount()) throw new SignInAgain();
    const key = await AsyncStorage.getItem(DEVICE_KEY);
    if (!key) throw new ApiError(401, 'Oturumun sona erdi. Uygulamayı yeniden açıp giriş yap.');
    const r = await call<{ session: string }>('POST', '/api/auth/dev', { deviceKey: key, deviceInfo: await myDevice() })
      .catch(signInAgainIfOff)
      .catch((e) => {
        // Refused for good (not the network, not a busy server): asked once, not again with every later call.
        if (!(e instanceof SignInAgain) && e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 429) lost = null;
        throw e;
      });
    await keepSession(r.session);
  })().finally(() => (reSigning = null));
  return reSigning;
}

/** Signs in again with this device's key. true: signed in (no ban any more); a ban refusal instead brings a fresh
 *  appeal session through onBlocked. */
export async function retrySignIn(): Promise<boolean> {
  await forgetSession();
  return reSignIn().then(
    () => true,
    () => false,
  );
}

/** Any route of the API with this session (the agency panels go through lib/agency-net). */
export const apiRequest = <T>(method: 'GET' | 'POST', path: string, body?: object) => call<T>(method, path, body);

/** The live line, with the global gifts (server/api/live-line.mjs lineGlobal; lib/live/global-gift), my
 *  family chat's changes (lineFamily; the chat screen reads it again) and every message to me, also those that send no
 *  push (lineMessage; an open chat reads on it, lib/live/messages), and Hemen Tanış's cards (lineMatch; lib/live/one-on-one), a man's too
 *  (meet: a streamer waits, server/api/match-rings.mjs), and a room reaching a high level (roomlevel; lib/live/room-level-news). */
const LIVE_LINE = '/api/live?global=1&family=1&dm=1&wins=1&match=1&meet=1&roomlevel=1';
/**
 * Opens my live line (lib/live/live-line): a request that stays open while the server writes events into it.
 * Null when there is no server or no session yet. Not compressed, so each event comes through as it is written.
 */
export async function openLiveLine(signal: AbortSignal): Promise<Response | null> {
  if (!BASE) return null;
  await restoreSession();
  if (!session) return null;
  return fetch(`${BASE}${LIVE_LINE}`, { headers: { Authorization: `Bearer ${session}`, Accept: 'text/event-stream', 'Accept-Encoding': 'identity' }, signal });
}

/** The live line's address and my session, for the line's second way of reading it (XMLHttpRequest). */
export async function liveLineTarget(): Promise<{ url: string; token: string } | null> {
  if (!BASE) return null;
  await restoreSession();
  return session ? { url: `${BASE}${LIVE_LINE}`, token: session } : null;
}
/** Ayarlar › Bağlantı testi: the server sends a ping on my line; `open` is how many lines it has from me. */
export const pingLiveLine = () => call<{ open: number }>('POST', '/api/live/ping', {});

/** Signs in with this device (creating the account with `name` the first time). */
export async function signIn(name: string): Promise<ServerUser> {
  lastName = name;
  const key = await deviceKey();
  const r = await call<{ session: string; user: ServerUser }>('POST', '/api/auth/dev', { deviceKey: key, name, deviceInfo: await myDevice(), ...(await integrity()) });
  await keepSession(r.session);
  return r.user;
}

/** This install's random key, made the first time it is needed. */
async function deviceKey() {
  let key = await AsyncStorage.getItem(DEVICE_KEY);
  if (!key) {
    key = randomId(24);
    await AsyncStorage.setItem(DEVICE_KEY, key);
  }
  return key;
}
/**
 * A sign-in's Play Integrity token (Emülatör engeli, lib/device-check) while the server asks for one: `{ integrity }`
 * or nothing. Never fails a sign-in: Play's refusal or no answer in 8 s goes as { error }. An iPhone brings Apple's
 * `markToken` instead, while the server keeps the ban mark (docs/BANLI_TELEFON.md).
 */
async function integrity(): Promise<{ integrity?: IntegrityField; markToken?: string }> {
  try {
    const [x, mark] = await Promise.all([integrityFor(await deviceKey()), markToken()]);
    return { ...(x ? { integrity: x } : {}), ...(mark ? { markToken: mark } : {}) };
  } catch {
    return {};
  }
}
/** The device signals for the server (lib/device-info); never fails a sign-in. */
async function myDevice() {
  try {
    return await deviceInfo(await deviceKey(), () => randomId(24));
  } catch {
    return undefined;
  }
}

/**
 * The ban mark's token (docs/BANLI_TELEFON.md) after an app start, so a phone that never signs in again is known too.
 * Behind the start, never part of it: Play may take seconds. A ban found here opens the ban screen through onBlocked.
 */
async function bringProof(info: DeviceInfo) {
  try {
    if (!proofDue(info.platform, Number(await AsyncStorage.getItem(PROOF_KEY)))) return;
    const proof = await integrity();
    if (!proof.markToken && !(proof.integrity && 'token' in proof.integrity)) return;
    await call('POST', '/api/devices/register', { deviceInfo: info, ...proof }, false, true);
    if (proof.integrity) await AsyncStorage.setItem(PROOF_KEY, String(Date.now()));
  } catch {
    // The next start brings it.
  }
}

/**
 * Once per app start, after the saved session worked: tells the server which device it is on. A device banned
 * since is refused here (the ban screen opens through onBlocked).
 */
let registered = false;
async function registerDevice() {
  if (registered) return;
  const info = await myDevice();
  if (!info) return;
  try {
    await call('POST', '/api/devices/register', { deviceInfo: info }, false, true);
    registered = true;
    void bringProof(info);
  } catch (e) {
    // Banned: onBlocked already heard it. Anything else: try again on the next start.
    // Emülatör engeli: the session ended there; the reason shows instead of a quiet sign-out.
    if (e instanceof ApiError && (e.data.code === 'device_banned' || e.data.code === 'emulator_blocked')) throw e;
  }
}

async function keepSession(s: string) {
  setSession(s);
  await AsyncStorage.setItem(SESSION_KEY, s);
}

const signedInListeners = new Set<() => void>();
/** Hears every sign-in that worked (lib/sanctions asks again for what failed before it). Returns the unsubscribe. */
export function onSignedIn(fn: () => void) {
  signedInListeners.add(fn);
  return () => void signedInListeners.delete(fn);
}

/**
 * The signed-in user: the saved session if it still works, else a new sign-in with this device. Calls made at
 * the same time share one sign-in.
 */
export function ensureSignedIn(name: string): Promise<ServerUser> {
  lastName = name;
  signingIn ??= (async () => {
    await restoreSession();
    const had = !!session;
    if (session) {
      try {
        const u = (await call<{ user: ServerUser }>('GET', '/api/me', undefined, false, true)).user;
        await registerDevice();
        return u;
      } catch (e) {
        // SignInAgain: the session ended and can't be renewed here (an account's, or device sign-in is off).
        if (e instanceof SignInAgain || !(e instanceof ApiError && e.status === 401)) throw e;
        setSession(null);
      }
    }
    if (await viaAccount()) throw new SignInAgain();
    // A first sign-in keeps the server's own refusal; one whose session just ended signs in again (signInAgainIfOff).
    return had ? signIn(name).catch(signInAgainIfOff) : signIn(name);
  })()
    .then((u) => {
      signedInListeners.forEach((l) => l());
      return u;
    })
    .finally(() => (signingIn = null));
  return signingIn;
}

export const me = () => call<{ user: ServerUser }>('GET', '/api/me').then((r) => r.user);
export const ledger = () => call<{ rows: ServerLedgerRow[] }>('GET', '/api/ledger').then((r) => r.rows);
export const testTopup = (amount: number, ref = newRef()) => call<{ user: ServerUser; replay: boolean }>('POST', '/api/wallet/test-topup', { amount, ref });
export const gift = (to: string, amount: number, ref = newRef()) => call<{ user: ServerUser; replay: boolean }>('POST', '/api/wallet/gift', { to, amount, ref });
/**
 * LiveKit token for a room; needs a signed-in user. A password room's token needs the password the person typed
 * (lib/live/room-password, keyed by the room id in `oda-<id>`); a refusal forgets it, so the room asks again. The
 * first connect after following someone there from their profile names them (`via`, lib/follow-room; the server
 * checks it and an older one ignores it).
 */
export async function voiceToken(room: string) {
  const id = room.startsWith('oda-') ? room.slice(4) : room;
  const password = roomPassword(id);
  const via = takeVia(id);
  try {
    const r = await call<{ token: string }>(
      'GET',
      `/token?room=${encodeURIComponent(room)}${password ? `&password=${encodeURIComponent(password)}` : ''}${via ? `&via=${encodeURIComponent(via)}` : ''}`,
    );
    return r.token;
  } catch (e) {
    if (password && e instanceof ApiError && e.status === 403) forgetRoomPassword(id);
    throw e;
  }
}

// --- Launch endpoints (server/api auth, gifts, purchases, push, media, live). Screens move to them one by one.
export type CatalogGift = { id: string; name: string; price: number; cat: string; minSvip: number };
export type CatalogPack = { id: string; productId: string; coins: number; firstBonus: number };
export type RankingRow = { rank: number; user: { id: string; name: string; avatarUrl: string | null }; score: number };
export type ServerSession = { id: string; device: string; createdAt: string; lastSeenAt: string; current: boolean };
export type StoreProof = { platform: 'android'; productId: string; token: string } | { platform: 'ios' | 'test'; productId: string; transactionId: string };

/**
 * Phone sign-in, step 1 (off on the server unless PHONE_SIGN_IN=1): the server texts a 6-digit code (a new one
 * every `retryAfter` seconds). `challenge` goes back with the code in step 2.
 */
export const otpStart = (phone: string) => call<{ sent: boolean; retryAfter: number; challenge: string }>('POST', '/api/auth/otp/start', { phone });

/** Phone sign-in, step 2: the code and step 1's `challenge` open a session. `isNew` = a new account (ask for the profile next),
 *  `needsPassword` = it has no password yet (ask for one next; false from an older server, which has none). */
export async function otpVerify(phone: string, code: string, challenge: string, name?: string, device?: string) {
  const r = await call<{ session: string; user: ServerUser; isNew: boolean; needsPassword?: boolean }>('POST', '/api/auth/otp/verify', { askRestore: true, phone, code, challenge, name, deviceKey: await deviceKey(), deviceInfo: await myDevice(), ...(await integrity()), device });
  await keepSession(r.session);
  await AsyncStorage.setItem(PROVIDER_KEY, 'phone');
  return { user: r.user, isNew: r.isNew, needsPassword: r.needsPassword === true };
}

/** "Şifreyle giriş" (docs/SIFRE.md): `login` is the app ID or the phone number as typed; no code is sent. */
export async function passwordSignIn(login: string, password: string, device?: string) {
  const r = await call<{ session: string; user: ServerMe }>('POST', '/api/auth/password', { askRestore: true, login, password, deviceKey: await deviceKey(), deviceInfo: await myDevice(), ...(await integrity()), device });
  await keepSession(r.session);
  await AsyncStorage.setItem(PROVIDER_KEY, 'password');
  return { user: r.user };
}
/** Sets or changes the account's password. Without `current` the sign-in must be a recent one (403 reauth_required). */
export const setPassword = (password: string, current?: string) => call<{ user: ServerMe }>('POST', '/api/me/password', { password, current }).then((r) => r.user);

export type CodeSent = { sent: boolean; retryAfter: number; challenge: string };
/** E-mail sign-in, step 1 (503 until the server has a mail provider): a 6-digit code to the address. */
export const emailStart = (email: string) => call<CodeSent>('POST', '/api/auth/email/start', { email });
/** E-mail sign-in, step 2: the code and step 1's `challenge` open a session. `isNew` = a new account. */
export async function emailVerify(email: string, code: string, challenge: string, device?: string) {
  const r = await call<{ session: string; user: ServerMe; isNew: boolean }>('POST', '/api/auth/email/verify', { askRestore: true, email, code, challenge, deviceKey: await deviceKey(), deviceInfo: await myDevice(), ...(await integrity()), device });
  await keepSession(r.session);
  await AsyncStorage.setItem(PROVIDER_KEY, 'email');
  return { user: r.user, isNew: r.isNew };
}

// Adding an address or checking a number on the signed-in account (Ayarlar). Never merges two accounts.
export const linkEmailStart = (email: string) => call<CodeSent>('POST', '/api/me/email/start', { email });
export const linkEmailVerify = (email: string, code: string, challenge: string) => call<{ user: ServerMe }>('POST', '/api/me/email/verify', { email, code, challenge }).then((r) => r.user);
export const linkPhoneStart = (phone: string) => call<CodeSent>('POST', '/api/me/phone/start', { phone });
export const linkPhoneVerify = (phone: string, code: string, challenge: string) => call<{ user: ServerMe }>('POST', '/api/me/phone/verify', { phone, code, challenge }).then((r) => r.user);
/** A wa.me link with a one-time message to our number; sending it checks the number (valid `expiresIn` s). */
export const whatsappStart = () => call<{ link: string; expiresIn: number }>('POST', '/api/me/phone/whatsapp');
export type PhoneCheck = { phone: string | null; pending: boolean; result: null | 'verified' | 'taken' | 'country' | 'no_number' | 'expired' };
/** The latest WhatsApp check of this account (the app asks every few seconds while it waits). */
export const phoneStatus = () => call<PhoneCheck>('GET', '/api/me/phone/status');

/** Google sign-in: Google's ID token opens a session (a device development account is linked, not replaced). */
export async function googleSignIn(idToken: string, device?: string) {
  const r = await call<{ session: string; user: ServerMe; isNew: boolean }>('POST', '/api/auth/google', { askRestore: true, idToken, deviceKey: await deviceKey(), deviceInfo: await myDevice(), ...(await integrity()), device });
  await keepSession(r.session);
  await AsyncStorage.setItem(PROVIDER_KEY, 'google');
  return { user: r.user, isNew: r.isNew };
}
/**
 * Apple sign-in (iPhone): Apple's identity token and the nonce whose hash it carries open a session. `name` is the
 * name Apple gave on the first sign-in (later ones have none); the server uses it only for a new account.
 */
export async function appleSignIn(idToken: string, nonce: string, name: string, device?: string) {
  const r = await call<{ session: string; user: ServerMe; isNew: boolean }>('POST', '/api/auth/apple', {
    askRestore: true,
    idToken,
    nonce,
    ...(name ? { name } : {}),
    deviceKey: await deviceKey(),
    deviceInfo: await myDevice(),
    ...(await integrity()),
    device,
  });
  await keepSession(r.session);
  await AsyncStorage.setItem(PROVIDER_KEY, 'apple');
  return { user: r.user, isNew: r.isNew };
}
/**
 * "Hesabımı geri al" (lib/delete-wait): the key a sign-in to a waiting account gave brings it back and opens its session.
 * Every sign-in above sends `askRestore`, so that it asks first; a server without the wait reads neither.
 */
export async function restoreAccount(restoreToken: string, provider: SignInWay, device?: string) {
  const r = await call<{ session: string; user: ServerMe }>('POST', '/api/auth/restore', { restoreToken, deviceKey: await deviceKey(), deviceInfo: await myDevice(), ...(await integrity()), device });
  await keepSession(r.session);
  await AsyncStorage.setItem(PROVIDER_KEY, provider);
  return { user: r.user };
}
/** True after a Google sign-in on this device. */
export const signedInWithGoogle = viaGoogle;
/** True after a Google, Apple, e-mail or phone sign-in on this device (not the development account). */
export const signedInWithAccount = viaAccount;
/** This phone already has its account: the device key stays after "Çıkış yap" and goes only when the account is deleted. */
export const hasDeviceAccount = async () => !!(await AsyncStorage.getItem(DEVICE_KEY));

/** The session held now, for a sign-out that ends later (lib/live/account liveSignOut). */
export const heldSession = () => restoreSession().then(() => session);
/**
 * Ends this session (or every session of the account) and forgets it on the device. `mine`: the session "Çıkış yap"
 * was pressed in. When the person has signed in again meanwhile (a slow network), the new session is left alone:
 * false, nothing was ended here.
 */
export async function logout(all = false, mine?: string | null): Promise<boolean> {
  const held = await heldSession();
  const ends = mine === undefined ? held : mine;
  if (session !== ends) return false;
  await call('POST', '/api/auth/logout', { all }).catch(() => {});
  if (session !== ends) return false;
  setSession(null);
  lastName = null;
  await AsyncStorage.multiRemove([SESSION_KEY, PROVIDER_KEY]);
  return true;
}

/** Asks the server to delete the account (DELETE /api/me; `eraseAt`: the day it will be erased, none from an older server,
 *  which erases at once), then forgets the session and the device key here. */
export async function deleteAccount() {
  const r = await call<{ deleted: boolean; eraseAt?: string | null }>('DELETE', '/api/me');
  setSession(null);
  lastName = null;
  await AsyncStorage.multiRemove([SESSION_KEY, PROVIDER_KEY, DEVICE_KEY]);
  return r;
}
export const sessions = () => call<{ sessions: ServerSession[] }>('GET', '/api/sessions').then((r) => r.sessions);
export const revokeSession = (id: string) => call<{ revoked: boolean }>('POST', '/api/sessions/revoke', { id });

export type CatalogCampaign = { percent: number; startsAt: string; endsAt: string; label: string };
/** GET /api/catalog. Hidden gifts and packs are left out; `campaign` only while one runs. An older server
 *  sends no campaign, exchange or v. The app reads it through lib/live/catalog-live (never trusted as is). */
export type CatalogBody = {
  gifts: CatalogGift[];
  counts: number[];
  packs: CatalogPack[];
  /** Abonelik's store products (server/api/vip.mjs); missing from an older server. */
  vipPlans?: { productId: string; days: number }[];
  svipXp: number[];
  purchases?: { testTopup: boolean; stores: { android: boolean; ios: boolean } };
  campaign?: CatalogCampaign | null;
  exchange?: { usdTry: number; minDiamonds: number };
  v?: number;
};
/** Gift prices, counts, coin packs and SVIP thresholds as the server charges them (no sign-in needed; gifts=2: the
 *  app's own gifts as changed in Yönetim › Hediyeler too; emoji=1: the emoji panel's packs, lib/live/catalog-live). */
export const catalog = () => call<CatalogBody>('GET', '/api/catalog?gifts=2&emoji=1');
// Şanslı hediyeler (server/api/lucky.mjs), only while the server has them on (GET /api/config `luckyGifts`): the
// server draws and pays the rewards in coins; the recipients get the panel's share of the value as diamonds.
export type ServerLuckyTier = { mult: number; weight: number };
/** `open`: takes sends today (the daily reward limit); `icon`: the package's own picture from the panel (null: none). */
export type ServerLuckyGift = { id: string; name: string; emoji: string; price: number; enabled: boolean; tiers: ServerLuckyTier[]; open?: boolean; icon?: string | null };
export type ServerLuckySend = {
  id: number; ref: string; giftId: string; room: string | null; count: number; to: string[]; price: number; cost: number; shared: number;
  payout: number; best: number; draws: number[]; configVersion: number; odds: ServerLuckyTier[]; at: string;
};
/** Off on the server: `{ version: 0, active: false, gifts: [] }` and nothing else. */
export type ServerLucky = {
  version: number; active?: boolean; gifts: ServerLuckyGift[]; announceFrom: number; share: number; counts?: number[]; minAge?: number; allowed?: boolean; minWealth?: number; wealthOk?: boolean; mine?: ServerLuckySend[];
};
export const lucky = () => call<ServerLucky>('GET', '/api/lucky');
/**
 * `count` of one package to each of `to`. `shown`: the price and settings' version the sheet showed; a moved one is a
 * 409 price_changed / odds_changed and nothing moves (server/api/lucky-rules.mjs checkShownLucky). `times`: combo taps
 * carried by this one request, count × times gifts to each. Off on the server: 409 lucky_closed.
 */
export const luckySend = (giftId: string, to: string[], count: number, room?: string, ref = newRef(), shown?: { price: number; version: number }, times = 1) =>
  call<{ send: ServerLuckySend; user: ServerUser; replay: boolean }>('POST', '/api/lucky/send', { giftId, to, count, room, ref, ...shown, ...(times > 1 ? { times } : {}) });

/** Where a gift outside a room was sent from (Gelir's sources on the server). */
export type GiftPlace = 'chat' | 'moment' | 'profile' | 'family';
/**
 * A gift at the server's price; `room` = sent on stage (no push to the recipient); `place` = where, outside a room;
 * `price` = the unit price the screen showed: the server refuses a gift whose price moved meanwhile (409
 * price_changed, with the price now), nothing is spent; `batch` = the send to many people it is a piece of, for the
 * room's one line (lib/gift-batch).
 */
export const sendGift = (to: string, giftId: string, count: number, room?: string, ref = newRef(), place?: GiftPlace, price?: number, batch?: GiftBatch) =>
  call<{ user: ServerUser; replay: boolean; total: number }>('POST', '/api/gifts/send', {
    to,
    giftId,
    count,
    room,
    ref,
    ...(place && !room ? { place } : {}),
    ...(price !== undefined ? { price } : {}),
    ...(batch && room ? { batch } : {}),
    // Profil izleri: this app knows the short mark (lib/profile-marks 'brief'); a server before it reads nothing here.
    brief: 1,
  });
/** Gelir's sources: the diamonds earned in the period, by where they came from (server wallet.mjs). */
export type IncomeSource = { key: string; label: string; diamonds: number; count: number; live: boolean };
export type IncomePeriod = 'day' | 'week' | 'month' | 'all';
/** Yayıncı Merkezi "Bu hafta": this week's diamonds day by day, Monday first, Türkiye time (server wallet.mjs). */
export const myWeek = () => call<unknown>('GET', '/api/wallet/week');
/** Yayıncı haftalık bonusu: this week's earnings, the tier reached and the next (server/api/host-bonus.mjs). */
export const myHostBonus = () => call<unknown>('GET', '/api/wallet/host-bonus');
/** VIP aylık değerlendirme: my month (server/api/vip-month.mjs). */
export const myVipMonth = () => call<unknown>('GET', '/api/vip/month');
/** Yükseltme koruma dönemi: `price` is what the screen showed (a moved price is a 409 price_changed). */
export const extendVip = (price: number, ref = newRef()) => call<{ user: ServerUser; replay: boolean; month: unknown }>('POST', '/api/vip/extend', { price, ref });
export const incomeSources = (period: IncomePeriod) => call<{ period: IncomePeriod; total: number; sources: IncomeSource[] }>('GET', `/api/wallet/income?period=${period}`);
export const rankings = (board: 'wealth' | 'charm', period: 'day' | 'week' | 'month') =>
  call<{ rows: RankingRow[] }>('GET', `/api/rankings?board=${board}&period=${period}`).then((r) => r.rows);
/** Agencies by what their streamers earned this day, week or month (the commission base). */
export type AgencyRankingRow = { rank: number; agency: { id: string; name: string; avatarUrl: string | null }; score: number };
export const agencyRankings = (period: 'day' | 'week' | 'month') =>
  call<{ rows: AgencyRankingRow[] }>('GET', `/api/rankings?board=agency&period=${period}`).then((r) => r.rows);

/** After a store purchase: the server checks it with Google / Apple and credits the coins once. `bonus` is the
 *  first-buy gift, `campaignBonus` a campaign's extra coins (missing from an older server). */
export const verifyPurchase = (proof: StoreProof) =>
  call<{ user: ServerUser; replay: boolean; coins: number; bonus: number; campaignBonus?: number }>('POST', '/api/wallet/purchase', proof);

/**
 * Jeton Yükle's "Kredi kartı" tab (server/api/web-store-app.mjs): the packs sold by card while the server offers it (the
 * panel's switch, off by default), an order with its payment page, and how the order went. Android only, with Google
 * Play's billing choice token (lib/live/billing-choice); every address comes from the server, never the app. `inApp`: this
 * app takes the payment in its own window (older ones opened the browser and are told it is off).
 */
export const cardShop = () => call<unknown>('GET', '/api/wallet/card-store?inApp=1').then(cardShopOf);
export const cardOrder = (from: CardFrom, pick: CardPick, legalVersion: string, idem: string) =>
  call<{ no: string; checkoutUrl: string; returnPath: string }>('POST', '/api/wallet/card-store/order', {
    ...from,
    package: pick.code,
    coins: pick.coins,
    bonusCoins: pick.bonusCoins,
    priceKurus: pick.priceKurus,
    currency: pick.currency,
    accepted: true,
    legalVersion,
    idem,
    lang: LANG === 'tr' ? 'tr' : 'en',
  });
export const cardOrderNow = (no: string) => call<{ order: CardOrder }>('GET', `/api/wallet/card-store/order?no=${encodeURIComponent(no)}`).then((r) => r.order);

/** Abonelik (server/api/vip.mjs): the server checks the store's subscription (or, on a test server, gives the plan's days)
 *  and answers with its end. `replay`: this purchase was already counted. */
export const subscribeVip = (proof: StoreProof) => call<{ user: ServerUser; replay: boolean; until: string | null; days: number }>('POST', '/api/vip/subscribe', proof);
export type VipSubscription = { platform: 'android' | 'ios' | 'test'; productId: string; until: string; autoRenewing: boolean | null; test: boolean };
/** My subscription as the server has it: its end (null when none runs) and the store subscriptions that run now. */
export const vipStatus = () => call<{ until: string | null; autoRenewing: boolean; subscriptions: VipSubscription[]; plans: { productId: string; days: number }[] }>('GET', '/api/vip');

/** A paid Hareketli in a server room (server/api/room-fx.mjs): the server's price, then it tells the room itself. */
export const roomAnimation = (room: string, animationId: string, ref = newRef()) =>
  call<{ user: ServerUser; replay: boolean; eventId: number; price: number }>('POST', '/api/rooms/animation', { room, animationId, ref });

/**
 * Koltuk rengi (server/api/room-seat-color.mjs): the room's empty-mic color, the colors it has now and when each of
 * them runs out (`until`, ISO times; none: for good; an older server sends none).
 */
/** `freeLeft`: colors the room's level still gives it free now (absent: an older server). */
export type RoomSeatColors = { color: string; owned: string[]; until?: Record<string, string>; freeLeft?: number };
export const roomSeatColor = (room: string) => call<RoomSeatColors>('GET', `/api/rooms/seat-color?room=${encodeURIComponent(room)}`);
/**
 * Sets it (owner only); a paid color the room doesn't have is bought with my coins, once, at the price and for the
 * days this phone showed (null: for good): another price or days now is a 409 price_changed, nothing taken.
 */
export const setRoomSeatColor = (room: string, color: string, shown: { price: number; days: number | null; free?: boolean }, ref = newRef()) =>
  call<RoomSeatColors & { price: number; user?: ServerUser; replay?: boolean }>('POST', '/api/rooms/seat-color', { room, color, price: shown.price, days: shown.days ?? 0, ref, ...(shown.free && { free: true }) });

/** Dinamik oda sıralaması: what this phone did in its room in about the last minute (lib/live/room-activity). */
export const roomActivity = (room: string, a: { talkSec: number; chats: number; idleSec: number; background: boolean; onCall: boolean; notCall?: string }) => call<{ ok: boolean }>('POST', '/api/rooms/activity', { room, ...a });

/**
 * Cilveli Mod (server/api/cilve.mjs): while on, each person's gift coins in this room today under their mic (server
 * user ids); `pk`: a PK runs, so the values count from its start. Switching and resetting: the room's staff only.
 */
export type RoomCilve = { on: boolean; since: string | null; values: Record<string, number>; pk: boolean; now: string };
export const roomCilve = (room: string) => call<RoomCilve>('GET', `/api/rooms/cilve?room=${encodeURIComponent(room)}`);
export const setRoomCilve = (room: string, on: boolean) => call<RoomCilve>('POST', '/api/rooms/cilve', { room, on });
export const resetRoomCilve = (room: string, user: string) => call<RoomCilve>('POST', '/api/rooms/cilve/reset', { room, user });
/** Sohbeti temizle: the server tells every phone in the room to empty its chat (the room's staff only). */
export const clearRoomChat = (room: string) => call<{ ok: boolean; at: string }>('POST', '/api/rooms/chat/clear', { room });

/** This phone's push token: an Expo one, or Firebase's own (kind 'fcm', lib/push), which the server sends to through Firebase. */
export const registerPush = (token: string, platform: 'ios' | 'android' | 'web', kind: 'expo' | 'fcm' | 'apns' = 'expo') =>
  call<{ registered: boolean }>('POST', '/api/push/register', { token, platform, kind, ...(LANG !== 'tr' && { lang: LANG }) });
export const unregisterPush = (token: string) => call<{ registered: boolean }>('POST', '/api/push/unregister', { token });

/** A signed address to PUT a photo or video to (with exactly `headers`); save `publicUrl` afterwards. */
export const uploadUrl = (
  kind: 'avatar' | 'cover' | 'moment' | 'dm' | 'album' | 'voice' | 'private' | 'notice' | 'music' | 'ticket' | 'report' | 'roombg' | 'roomcover' | 'eventcover' | 'familycover' | 'familychat' | 'familyvoice' | 'dmvoice' | 'gifticon' | 'giftvideo' | 'giftsource' | 'animsrc',
  contentType: string,
  size: number,
) =>
  call<{ uploadUrl: string; method: 'PUT'; headers: Record<string, string>; publicUrl: string; expiresIn: number }>('POST', '/api/media/upload-url', { kind, contentType, size });

/**
 * A file picked on the phone, read as bytes with the type the phone gave it ('' when unknown). Web only: on a phone
 * the whole file in memory is what ran Android out of memory (Expo's fetch keeps the body twice), so uploads go
 * through lib/file-upload, which streams the file from disk there. Bytes, not a Blob:
 * Expo's fetch sends a Blob with the Blob's own type, which is empty for files read from the phone, so the type
 * the server was asked for would be lost on the upload.
 */
export async function readFile(uri: string): Promise<{ data: ArrayBuffer; type: string }> {
  const res = await fetch(uri);
  if (!res.ok) throw new Error(`read ${res.status}`);
  return { type: res.headers.get('content-type')?.split(';')[0].trim() ?? '', data: await res.arrayBuffer() };
}

/** Why the storage refused an upload: its status, and the reason word it gave when there is one ("403 AccessDenied"). */
export async function storageRefusal(res: Response): Promise<string> {
  return refusalOf(res.status, await res.text().catch(() => ''));
}
/** storageRefusal from a status and the storage's answer as text (lib/file-upload's native upload gives these). */
export function refusalOf(status: number, body: string): string {
  const code = /<Code>([A-Za-z]{2,40})<\/Code>/.exec(body)?.[1];
  return code ? `${status} ${code}` : String(status);
}

/** Listener counts of every voice room with people in it (LiveKit room names, e.g. oda-r1). */
export const liveRooms = () => call<{ rooms: { room: string; listeners: number }[] }>('GET', '/api/rooms/live').then((r) => r.rooms);

// --- Live mode (lib/live): profile, people, rooms, messages, follows and the Gelir wallet on the server.
/** `publicNo`: the person's own number (server/api/public-no.mjs), their profile's ID and their room's; an older
 *  server sends none (the app then shows none, data/profile publicIdOf). */
/** `verified`: the blue badge, their face matched this very photo (server/api/verify.mjs); an older server sends none. */
export type ServerProfile = { username: string | null; gender: 'Kadın' | 'Erkek' | null; age: number | null; city: string | null; bio: string; interests: string[]; avatarUrl: string | null; publicNo?: string | null; verified?: boolean; /** Kapak resmi: null when none is set; an older server sends none. */ coverUrl?: string | null };
/** `genderHidden`: I chose "Gizli" (others don't get my gender; I still do). */
/** `messageRight`: Mesaj izni (server/api/dm-right.mjs): my phone number passes in private messages. */
export type ServerMe = ServerUser & ServerProfile & { role?: string; messageRight?: boolean; genderHidden?: boolean; womanVerified?: boolean; womanVerifyFrom?: string | null };
/** How far someone is from me by our two profile cities (server/api/city-coords.mjs), rounded: never a location.
 *  Null when either city is unknown or their profile is private to me; an older server sends none. */
export type CityDistance = { km: number; sameCity: boolean };
/** By the two phones' approximate places (server/api/nearby.mjs), up to the next 10 km: sent only when both have one. It is
 *  the one to show then; `distance` stays the cities'. */
export type NearDistance = { km: number };
/** `followers` / `following`: totals; `oneWay`: the same without the people who follow each other (friends), as the
 *  profile shows them (lib/follow-ties tieCounts; an older server sends none). */
/** `genderVerified`: their gender check passed (server verify.mjs genderChecked), yes or no; an older server sends none. */
export type PublicUser = { id: string; name: string } & ServerProfile & { genderVerified?: boolean } & { followers: number; following: number; oneWay?: { followers: number; following: number }; isFollowing: boolean; blockedByMe: boolean } & Partial<ProfileMore> & { distance?: CityDistance | null; near?: NearDistance } & {
  /** Asked with `card` (userProfile): their medal ids; unchecked, lib/person-card medalIds reads them. */
  medals?: unknown;
  /** Ses tanıtımı (server/api/voice-intro.mjs): their clip or null; an older server sends none. Unchecked: lib/voice-intro-core parseVoice. */
  voice?: unknown;
};
export type UserCard = { id: string; name: string; avatarUrl: string | null; publicNo?: string | null };
/** `level` / `xp`: the owner's room level, earned on the server from gifts in their room. `micCount` / `layoutId`:
 *  the mics and layout the owner or a room admin chose (null = the default). `lockedSeats`: mics the staff locked;
 *  `micQueue`: members ask for a mic and the staff let them up. */
export type ServerRoom = {
  id: string;
  /** Dinamik oda sıralaması (server/api/room-rank.mjs): its last score (null before the first count), pinned by staff. */
  rankScore?: number | null;
  pinned?: boolean;
  /** The room's ID: its owner's own number, the same however often it opens (an older server sends none). */
  code?: string;
  owner: UserCard;
  title: string;
  announcement: string;
  roomType: string;
  hasPassword: boolean;
  createdAt: string;
  closed: boolean;
  /** Resting for lack of staff (server/api/room-autoclose.mjs): only its owner and admins get in, and their coming
   *  opens it again. An older server sends none. */
  paused?: boolean;
  listeners: number;
  level?: number;
  xp?: number;
  micCount?: number | null;
  layoutId?: string | null;
  lockedSeats?: number[];
  micQueue?: boolean;
  /** The owner's choice of look: a room background id (null: none), the theme, gift effects on or off. */
  coverId?: string | null;
  theme?: string;
  giftEffects?: boolean;
  /** Oda süslemesi and Oda kapağı (server/api/room-decor.mjs): the free background chosen (null: the theme's
   *  stage), what every phone draws behind the stage now, and the uploaded card picture. An older server sends none. */
  bgId?: string | null;
  background?: RoomBackground;
  coverUrl?: string | null;
  /** Dinamik oda kapağı (Rütbe): the animated card picture while the owner's right holds; coverUrl is its still frame. */
  coverAnimUrl?: string | null;
  /** Oda ayarları and Moderasyon, the same on every phone (server/api/room-rules.mjs). */
  rules?: RoomRules;
  /** Patron koltuğu's holder while their sitting runs (server/api/boss-seat.mjs; what older apps read). */
  boss?: UserCard | null;
  /** Patron koltuğu while it is on: its mode, the sitting and the numbers the sheet shows. An older server sends none. */
  bossSeat?: BossSeatView | null;
  /** The Odalar row's chips (server/api/room-social.mjs): the owner's agency or family, a running in-room PK, and
   *  the room's place in this week's gift ranking (1–3, else null). */
  agency?: { id: string; name: string } | null;
  /** tag and membersOnly: Aile Faz 2 (a room linked to a family as members-only); an older server sends neither. */
  family?: { id: string; name: string; tag?: unknown; membersOnly?: unknown } | null;
  pk?: boolean;
  weekRank?: number | null;
  /** Following the room (server/api/room-follow.mjs), on the read of one room: how many follow it, and whether I do. */
  followers?: number;
  following?: boolean;
  /** Etkinlik Merkezi (server/api/events.mjs): the room's running event, else its next one within a day. */
  event?: RoomEventBrief | null;
};
/**
 * Patron koltuğu as the server reads it (server/api/boss-seat.mjs). `mode`: Otomatik (gifts decide) or Davet (the owner
 * seats someone). `holder` while a sitting runs; `until` its end (null: Davet, no end), `left` seconds to it as of the
 * read, `spent` the holder's coins in this sitting. `minCoins` one send needs to sit on the empty seat, `minutes` a
 * sitting lasts and each further gift adds, `holdSeconds` before anyone may take the seat.
 */
export type BossSeatView = {
  mode: 'auto' | 'invite';
  holder: UserCard | null;
  since: string | null;
  until: string | null;
  left: number | null;
  spent: number;
  minCoins: number;
  minutes: number;
  holdSeconds: number;
};
/** Davet mode: the owner seats someone or takes them off; either mode: the holder gets up. */
export type BossAction = { action: 'seat'; user: string } | { action: 'clear' | 'leave' };
export const roomBoss = (room: string, body: BossAction) => call<{ room: ServerRoom }>('POST', '/api/rooms/boss', { room, ...body }).then((r) => r.room);
/** A server room's rules (server/api/room-rules.mjs). */
export type RoomRules = {
  micPermission: 'everyone' | 'members';
  bossSeat: boolean;
  /** An older server sends none (Otomatik). */
  bossMode?: 'auto' | 'invite';
  /** "1. koltuk yalnız bana": the crowned mic 1 only for the owner (lib/crown-seat); an older server sends none (it kept it for them). */
  ownerSeatOnly?: boolean;
  joinMode: 'open' | 'apply' | 'closed';
  manageMembers: 'owner' | 'admins';
  manageFunctions: 'owner' | 'admins';
  autoRemoveDays: 0 | 7 | 14 | 30;
  /** Most people in the room at once; null: the level's most. */
  limit: number | null;
  profileVisible: boolean;
  videoPrivacy: boolean;
  bot: boolean;
  slowMode: boolean;
  words: string[];
  /** Giriş efektleri in the room (Rütbe şartnamesi §9): all, the banner only, none; an older server sends none (all). */
  entryEffects?: 'all' | 'light' | 'off';
};
/** `since`: when they joined (null for the owner and the staff, who are members without joining). */
export type RoomMember = UserCard & { since: string | null };
/**
 * The room card's Oda üyeleri: `total` counts the owner and staff with the members (as the full list does), `members`
 * the first of them, staff first. `mine` 'admin': I'm a Yönetici or Süper Yönetici, a member as staff.
 */
export type RoomMembers = { members: RoomMember[]; total: number; joined?: number; cap: number; mine: 'owner' | 'admin' | 'member' | 'pending' | null; joinMode: RoomRules['joinMode']; canManage: boolean; pending: RoomMember[] };
/** `image`: a photo in the chat (its storage address), null for text only. */
/** `gift`: the line a gift sent from a chat writes (newer servers; lib/dm-gift-fx parses it). */
export type DirectMessage = {
  id: number;
  from: string;
  to: string;
  text: string;
  image?: string | null;
  event?: SharedEvent;
  gift?: unknown;
  createdAt: string;
  readAt: string | null;
  /** Newer servers (27 Nov 2026): the message it answers, a take-back, a paid photo (lib/dm-thread reads them). */
  replyTo?: unknown;
  retracted?: unknown;
  paidPhoto?: unknown;
  /** A Coins Bank's WhatsApp number or IBAN card (Dec 2026 servers; lib/pay-info parsePayCard). */
  card?: unknown;
  /** A voice message's recording and length (17 Dec 2026 servers; lib/dm-thread voiceOf). */
  voice?: unknown;
};
/** An event sent in a message (Etkinlik Merkezi "Arkadaşına gönder"); older servers never send it. */
export type SharedEvent = { id: number; title: string | null; startsAt: string | null };
/** user.online / user.lastSeenAt: newer servers (Dec 2026), unchecked (lib/presence parses them). */
export type ServerConversation = { user: UserCard & { online?: unknown; lastSeenAt?: unknown }; last: DirectMessage; unread: number; /** Pinned on top of my list (Dec 2026 servers). */ pinnedAt?: string };
export type ServerLock = { id: number; amount: number; channel: string; channelLabel: string; unlockAt: string; createdAt: string; from: { id: string; name: string } | null; gift: { id: string; count: number } | null };
/** `verify`: the earnings waiting for the gender check (unchecked: lib/earn-verify); an older server sends none. */
export type ServerEarnings = { diamonds: number; withdrawable: number; locked: number; lockDays: { store: number; jeton: number }; locks: ServerLock[]; verify?: unknown };

export type ProfilePatch = { name?: string; gender?: 'Kadın' | 'Erkek'; birthDate?: string; city?: string; bio?: string; interests?: string[]; avatarUrl?: string | null; coverUrl?: string | null };
export const updateProfile = (p: ProfilePatch) => call<{ user: ServerMe }>('PATCH', '/api/me', p).then((r) => r.user);
/** Someone's agency (an approved one they stream in now) and family, on their profile. */
/** family: rank, tag and level from Aile Faz 1–2 (an older server sends only id, name and role; unchecked, read with care). */
export type ProfileTies = { agency: { id: string; name: string; /** 'owner' or 'streamer'; an older server sends none. */ role?: unknown } | null; family: { id: string; name: string; role: 'owner' | 'helper' | 'member'; rank?: unknown; tag?: unknown; level?: unknown } | null };
/**
 * Someone by the number they gave me (server/api/public-no.mjs): their own 8-digit ID (their room's too), a special
 * ID they have, or an open room's older 8-digit ID; their room if it is open. 404: nobody (an older server: no such
 * call, also 404); a malformed answer: null.
 */
export const lookup = (no: string) => call<unknown>('GET', `/api/lookup?no=${encodeURIComponent(no)}`).then(parseLookup);
/**
 * `visit`: opened on the profile screen, so it counts as a visit (Profil ziyaretçileri); a person card doesn't. `card`:
 * the room's person card, which doesn't ask for the received-gift count or the medals it doesn't show
 * (server/api/social.mjs `card=1`; an older server ignores it; since 22 Nov 2026 the card shows no medals, so it no
 * longer sends `medals=1`). `looks`: their shop look as the server sent it (unchecked: lib/person-card cardLookOf).
 */
export const userProfile = (id: string, visit = false, card = false) =>
  call<{ user: PublicUser; room?: unknown; looks?: unknown; marks?: unknown } & Partial<ProfileTies>>('GET', `/api/user?id=${encodeURIComponent(id)}${visit ? '&visit=1' : ''}${card ? '&card=1' : ''}`).then((r) => ({
    ...r.user,
    agency: r.agency ?? null,
    family: r.family ?? null,
    // The room they are in now ("Şu an odada"); an older server sends none.
    room: parseHereRoom(r.room),
    looks: r.looks,
    // Profil izleri on their photo (unchecked: lib/profile-marks parseMarks reads it); an older server sends none.
    marks: r.marks,
  }));
/** Someone who opened my profile in the last 7 days. */
export type ServerVisitor = { id: string; name: string; avatarUrl: string | null; visits: number; lastAt: string };
/** A visit without who made it (no VIP): how many times and when, to the minute. */
export type HiddenVisitor = { visits: number; lastAt: string };
/**
 * Profil ziyaretçileri: how many came, and who (`visitors`, with the Abonelik or a Rütbe's "Profil ziyaretçi geçmişi":
 * null without them). Without them, `hidden` has the same visits without anyone's id, name or photo (an older server
 * leaves it out); with a Rütbe alone, `visitors` holds its own last `days` and `hidden` the older ones.
 */
export const myVisitors = () => call<{ count: number; visitors: ServerVisitor[] | null; hidden?: HiddenVisitor[]; days?: number }>('GET', '/api/me/visitors');
export const follow = (to: string, on: boolean) => call<{ following: boolean }>('POST', '/api/follow', { to, follow: on }).then((r) => r.following);
/** Keşfet: real people, most recently active first, with how far each is from me by city (no location). */
export type DiscoverUser = { id: string; name: string } & ServerProfile & { online: boolean; levels?: Levels; country?: string | null; distance?: CityDistance | null; near?: NearDistance; /** They turned "Ana Sayfa'da öne çıkma" off: their Yankı doesn't lift them (sent only then). */ noBoost?: boolean };
/** Keşfet's lists (server/api/social.mjs): most recently active, newest accounts, who 1v1 lifts, or Yakındakiler (nearest first, then my city). */
export type DiscoverList = 'home' | 'new' | 'featured' | 'near';
export const discover = (list: DiscoverList = 'home') => call<{ users: DiscoverUser[] }>('GET', `/api/discover${list === 'home' ? '' : `?list=${list}`}`).then((r) => r.users);
/** Yakındakiler (server/api/nearby.mjs): my place as the middle of a cell (lib/near-cell), its deletion, and Uzaklığımı gizle. */
export type MyNearby = { hidden: boolean; located: boolean };
export const myNearby = () => call<MyNearby>('GET', '/api/me/nearby');
export const sendNearPlace = (cell: { lat: number; lon: number }) => call<MyNearby>('POST', '/api/me/nearby/location', cell);
export const forgetNearPlace = () => call<MyNearby>('DELETE', '/api/me/nearby/location');
export const hideNearDistance = (hidden: boolean) => call<MyNearby>('PATCH', '/api/me/nearby', { hidden });
/** Yükleme kaynağı (server/api/install-source.mjs): what Google Play passed with the install, once after a sign-up. */
export const sendInstallSource = (referrer: string) => call<{ saved: boolean }>('POST', '/api/me/install-source', { referrer });
/**
 * İlk alıcılar (server/api/ad-buyers.mjs): Jeton Yükle showed its packs, or the store's payment window was asked for. Our
 * server keeps it for a new account's first days only. Sent and forgotten: nothing waits for it, and a failed one is lost.
 */
export const noteShopStep = (step: 'view' | 'checkout') => void call('POST', '/api/me/shop-step', { step, ref: newRef() }).catch(() => {});
/**
 * Google ölçümü (server/api/first-topup.mjs): whether this account has just made its first real payment, answered yes to one
 * `ref` only. `age`: seconds since the person allowed the measuring; `over`: nothing to tell, now or later.
 */
export const firstTopup = (ref: string, age: number) => call<{ first: boolean; over: boolean }>('POST', '/api/me/first-topup', { ref, age });
/** Blocking also ends follows both ways on the server; the other person is not told. */
export const block = (to: string, on: boolean) => call<{ blocked: boolean }>('POST', '/api/block', { to, block: on }).then((r) => r.blocked);
export const followingList = () => call<{ users: UserCard[] }>('GET', '/api/following').then((r) => r.users);
export type FollowCard = UserCard & { followedAt: string };
/** Who follows me / whom I follow, newest first, both ways counted (the server refuses anyone else's lists). */
export const followList = (side: 'followers' | 'following') => call<{ users: FollowCard[] }>('GET', `/api/${side}`).then((r) => r.users);

export const serverRooms = () => call<{ rooms: ServerRoom[] }>('GET', '/api/rooms').then((r) => r.rooms);

/** Oda içi PK on the server (server/api/pk.mjs): ids are server user ids, times ISO; `now` is the server's clock. */
export type ServerPk = {
  id: string;
  room: string;
  mode: 'solo' | 'team';
  status: 'active' | 'done' | 'cancelled';
  startedBy: string;
  durationMin: number;
  participants: string[];
  red: string[];
  blue: string[];
  /** Takım PK: on a mic at the start but left out of both teams; they don't join later. An older server sends none. */
  out?: string[];
  startAt: string;
  endAt: string;
  /** Points per sender → recipient (team: the recipient's team). */
  pairs: { from: string; to: string; team: 'red' | 'blue' | null; points: number; gifts: number }[];
  people: UserCard[];
};
export type ServerPkAnswer = { pk: ServerPk | null; now: string };
export type ServerPkStart =
  | { room: string; mode: 'solo'; durationMin: number; participants: string[]; ref: string }
  | { room: string; mode: 'team'; durationMin: number; red: string[]; blue: string[]; out: string[]; ref: string };
export const roomPk = (room: string) => call<ServerPkAnswer>('GET', `/api/rooms/pk?room=${encodeURIComponent(room)}`);
export const startServerPk = (body: ServerPkStart) => call<ServerPkAnswer>('POST', '/api/rooms/pk', body);
/** I'm on a mic while the room's PK runs: I join it (the server checks my mic and picks my team). */
export const joinServerPk = (room: string) => call<ServerPkAnswer>('POST', '/api/rooms/pk/join', { room });
export const cancelServerPk = (room: string) => call<ServerPkAnswer>('POST', '/api/rooms/pk/cancel', { room });
/** `password` (4–32 characters, optional): only people who type it get into the room's voice. */
export const createRoom = (title: string, announcement = '', roomType = 'free', password?: string) =>
  call<{ room: ServerRoom }>('POST', '/api/rooms', { title, announcement, roomType, ...(password ? { password } : {}) }).then((r) => r.room);
/** Before the "Oda oluştur" form: may I open a room? ok: false carries the Cömertlik shortfall (lib/live/room-open). */
export const roomOpenCheck = () => call<{ ok: boolean; code?: string; need?: number; have?: number; points?: number; needPoints?: number }>('GET', '/api/rooms/open-check');
export const closeRoom = (id: string) => call<{ closed: boolean }>('POST', '/api/rooms/close', { id });
/** One room as everyone sees it now (listeners, level, mics, layout). */
export const serverRoom = (id: string) => call<{ room: ServerRoom }>('GET', `/api/room?id=${encodeURIComponent(id)}`).then((r) => r.room);
/** What the room screen can change on the server: the name and bulletin (owner and Süper Yönetici), the lock
 *  (owner only), the mics, the layout and the mic queue (owner or a room admin; null = back to the default). */
export type RoomPatch = {
  title?: string;
  announcement?: string;
  password?: string | null;
  micCount?: number | null;
  layoutId?: string | null;
  /** For the classic grid: how many mics it has here, so the server moves whoever sits beyond them. */
  mics?: number;
  micQueue?: boolean;
  coverId?: string | null;
  theme?: string;
  giftEffects?: boolean;
  roomType?: string;
  rules?: Partial<RoomRules>;
};
export const updateRoom = (id: string, patch: RoomPatch) => call<{ room: ServerRoom }>('POST', '/api/rooms/update', { id, ...patch }).then((r) => r.room);
/**
 * Oda Süslemesi and Oda Kapağı as the room's settings show them (server/api/room-decor.mjs; the demo builds the same
 * from its own state, lib/room-decor). `pick`: what is chosen over the free background ('custom', a paid sku or
 * null); `showing`: what the room draws now. `paid.items[].until`: owned until then; `custom.until`: the paid term.
 * This app asks with bgs=2 (Mağaza › Oda arka planı, server/api/room-bgs.mjs): every background with its `name` and
 * picture (`url`, null: the app's own art); a paid one's `days` null is for good and `owned` says the owner has it now;
 * a free one's `onSale` false is no longer offered (the room that shows it keeps it). lib/room-decor parseRoomDecor
 * makes an answer safe.
 */
export type RoomDecor = {
  level: number;
  canEdit: boolean;
  owner: boolean;
  bgId: string | null;
  pick: string | null;
  showing: RoomBackground;
  free: RoomDecorFree[];
  paid: { on: boolean; items: RoomDecorPaid[] };
  /**
   * `rank`: the term running is the Rütbe's (Özel oda arka planı: free while the owner's Rütbe gives it, ends with it);
   * `rankRight`: that right for the owner (null for a Süper Yönetici). An older server sends neither.
   */
  custom: { on: boolean; price: number; days: number; until: string | null; url: string | null; changesLeft: number; removed: boolean; rank?: boolean; rankRight?: MediaRight | null };
  /**
   * `url`: the still cover. Dinamik oda kapağı (Rütbe; an older server sends none): the animated one kept and whether
   * it shows now, the owner's right (null for a Süper Yönetici) and the limits of what is made.
   */
  cover: { url: string | null; animUrl?: string | null; animShown?: boolean; right?: MediaRight | null; limits?: MediaLimits };
};
export type RoomDecorFree = { id: string; minLevel: number; open: boolean; name?: string; url?: string | null; onSale?: boolean };
export type RoomDecorPaid = { sku: string; name: string; price: number; days: number | null; onSale: boolean; until: string | null; owned?: boolean; url?: string | null };
type DecorAnswer = { room: ServerRoom; decor: RoomDecor };
export const roomDecor = (room: string) => call<{ decor: RoomDecor }>('GET', `/api/rooms/decor?room=${encodeURIComponent(room)}&bgs=2`).then((r) => r.decor);
/** A free background (`bgId` null: the theme's stage), or one of what the owner has: 'custom' or a paid sku. */
export const pickRoomBackground = (room: string, pick: { pick: 'free'; bgId: string | null } | { pick: string }) => call<DecorAnswer>('POST', '/api/rooms/decor/pick', { room, ...pick, bgs: 2 });
/** A paid background at the price and days the shelf showed (`days` null: for good): either moved is 409 price_changed. */
export const buyRoomBackground = (room: string, sku: string, price: number, days: number | null, ref: string) =>
  call<DecorAnswer & { user: ServerUser; replay: boolean }>('POST', '/api/rooms/decor/buy', { room, sku, price, days, bgs: 2, ref });
/** The owner's own picture (already uploaded, kind 'roombg'): a purchase outside a term (`charged`), a free change inside one. */
export const setRoomCustomBackground = (room: string, url: string, price: number, ref: string) =>
  call<DecorAnswer & { user?: ServerUser; replay?: boolean; charged: boolean }>('POST', '/api/rooms/decor/custom', { room, url, price, ref, bgs: 2 });
/** Özel oda arka planı (Rütbe): the owner's own picture (kind 'roombg') as the background for free while the right holds; no coins move. */
export const setRoomRankBackground = (room: string, url: string) => call<DecorAnswer & { replay: boolean }>('POST', '/api/rooms/decor/custom/rank', { room, url, bgs: 2 });
export const removeRoomCustomBackground = (room: string) => call<DecorAnswer>('POST', '/api/rooms/decor/custom/remove', { room, bgs: 2 });
/** Oda Kapağı: an uploaded picture (kind 'roomcover') as the room's card picture; null takes it off. */
export const setRoomCover = (room: string, url: string | null) => call<{ room: ServerRoom }>('POST', '/api/rooms/cover', { room, url }).then((r) => r.room);
/** Dinamik oda kapağı (Rütbe): the owner's uploaded video or GIF ('animsrc') made into the room's animated cover, or taken off. */
export const setRoomAnimatedCover = (room: string, url: string) => call<DecorAnswer & { replay: boolean }>('POST', '/api/rooms/cover/animated', { room, url, bgs: 2 });
export const removeRoomAnimatedCover = (room: string) => call<DecorAnswer & { removed: boolean }>('POST', '/api/rooms/cover/animated/remove', { room, bgs: 2 });
/** Oda üyeleri (server/api/rooms.mjs): the list, my membership and, for those who answer them, the requests. */
export const roomMembers = (room: string) => call<RoomMembers>('GET', `/api/rooms/members?room=${encodeURIComponent(room)}`);
export const joinRoomMembers = (room: string) => call<{ status: 'member' | 'pending' }>('POST', '/api/rooms/members/join', { room });
export const leaveRoomMembers = (room: string) => call<{ status: null }>('POST', '/api/rooms/members/leave', { room });
export const answerRoomMember = (room: string, user: string, accept: boolean) => call<{ status: 'member' | null }>('POST', '/api/rooms/members/answer', { room, user, accept });
export const removeRoomMember = (room: string, user: string) => call<{ status: null }>('POST', '/api/rooms/members/remove', { room, user });
/** The room card's member list (server/api/room-members.mjs): staff first, then members, a page at a time.
 *  `seenAt`: when they were last in the room (null: not known, or they don't show it). */
export type RoomMemberFilter = 'all' | 'in' | 'out' | 'pending';
export type RoomMemberRow = UserCard & { role: 'owner' | 'super' | 'admin' | 'member' | 'pending'; since: string | null; seenAt: string | null; inRoom: boolean };
export type RoomMemberPage = { rows: RoomMemberRow[]; counts: Record<RoomMemberFilter, number>; nextOffset: number | null; canManage: boolean };
export const roomMemberList = (room: string, filter: RoomMemberFilter, offset = 0) =>
  call<RoomMemberPage>('GET', `/api/rooms/members/list?room=${encodeURIComponent(room)}&filter=${filter}&offset=${offset}`);
/** A room's Moderasyon geçmişi (server/api/room-modlog.mjs): owner, admins and platform staff; read by lib/room-modlog. */
export const roomModlog = (room: string, before: string | null = null) =>
  call<unknown>('GET', `/api/room/modlog?room=${encodeURIComponent(room)}${before ? `&before=${encodeURIComponent(before)}` : ''}`);
/** Following a room (server/api/room-follow.mjs): the follow is on the room's account, so it stays when the room
 *  closes and opens again. `followedRooms`: open ones first, then the closed ones (`closed`). */
export type RoomFollowAnswer = { following: boolean; followers: number };
export const followRoom = (room: string) => call<RoomFollowAnswer>('POST', '/api/rooms/follow', { room });
export const unfollowRoom = (room: string) => call<RoomFollowAnswer>('POST', '/api/rooms/unfollow', { room });
export const followedRooms = () => call<{ rooms: ServerRoom[] }>('GET', '/api/rooms/followed').then((r) => r.rooms);
/** Oda etkinlikleri (server/api/room-events.mjs). */
export type ServerRoomEvent = { id: number; title: string; desc: string; when: string; type: string; by: { id: string; name: string }; going: boolean; attendees: number; cancelled: boolean; createdAt: string; mine: boolean };
export const roomEvents = (room: string) => call<{ events: ServerRoomEvent[] }>('GET', `/api/rooms/events?room=${encodeURIComponent(room)}`).then((r) => r.events);
export const addRoomEvent = (room: string, e: { title: string; desc: string; when: string; type: string }) => call<{ event: ServerRoomEvent }>('POST', '/api/rooms/events', { room, ...e }).then((r) => r.event);
export const cancelRoomEvent = (id: number) => call<{ event: ServerRoomEvent }>('POST', '/api/rooms/events/cancel', { id }).then((r) => r.event);
export const goRoomEvent = (id: number, going: boolean) => call<{ event: ServerRoomEvent }>('POST', '/api/rooms/events/going', { id, going }).then((r) => r.event);

// --- Etkinlik Merkezi (server/api/events.mjs) ---------------------------------------------------------------------
export type EventState = 'draft' | 'review' | 'rejected' | 'cancelled' | 'upcoming' | 'live' | 'ended';
export type EventItem = {
  id: number;
  title: string;
  description: string;
  category: { id: string; name: string; icon: string };
  theme: string;
  coverUrl: string | null;
  room: { id: string; title: string; closed: boolean };
  host: { id: string; name: string; avatarUrl: string | null };
  startsAt: string;
  endsAt: string;
  startedAt: string | null;
  endedAt: string | null;
  endReason: 'owner' | 'time' | 'room_closed' | 'not_started' | 'admin' | null;
  state: EventState;
  stateLabel: string;
  capacity: number | null;
  reservation: boolean;
  visibility: 'public' | 'room';
  /** Places taken, and people who came while it ran. */
  reserved: number;
  came: number;
  /** My place: confirmed, cancelled, attended, missed (null: none). */
  mine: 'confirmed' | 'waiting' | 'cancelled' | 'attended' | 'missed' | null;
  /** What everyone who comes gets in Çantam when it ends (the team's; older servers leave it out): `days` null for
   *  good, `given` to how many once given. */
  reward?: { sku: string; kind: string; name: string; days: number | null; given?: number } | null;
};
export type EventDetail = EventItem & {
  rules: string;
  rejectReason: string | null;
  cancelReason: string | null;
  rank: number;
  /** post: put it on my own Anlar (its room's owner and Süper Yöneticileri; an older server leaves it out). */
  can: { edit: boolean; cancel: boolean; start: boolean; end: boolean; reserve: boolean; people: boolean; post?: boolean };
  /** My Anlar post of it (null: none); sent only to those who may post it. */
  post?: string | null;
  startFrom: string;
  startUntil: string;
  history?: { action: string; by: string; at: string; detail: Record<string, unknown> }[];
  /** The Süper Yönetici who entered it for the room's owner (null: the owner's own; the room's staff and admins only). */
  enteredBy?: { name: string; publicNo: string | null } | null;
  /** Aşama 4 (older servers leave them out): this place's reminders (null without a confirmed place), every event's
   *  reminders off (Ayarlar), the kinds the platform sends, and taken down by the platform. */
  remind?: boolean | null;
  remindersOff?: boolean;
  reminders?: ReminderKind[];
  removed?: boolean;
};
/** The reminders a place gets (server/api/event-rules.mjs REMINDER_KINDS). */
export type ReminderKind = 'hour' | 'quarter' | 'start';
export type EventCategory = { id: string; name: string; icon: string; theme: string };
export type EventTheme = { id: string; name: string; minLevel: number };
export type EventMeta = {
  categories: EventCategory[];
  themes: EventTheme[];
  rules: { minRoomLevel: number; minLeadMinutes: number; maxMinutes: number; maxCapacity: number; graceMinutes: number; /** Older servers leave these out (lib/events guideRules). */ earlyMinutes?: number; strikeLimit?: number; blockDays?: number; reminders?: ReminderKind[] };
  /** The rooms I may apply for: mine first, then those I am Süper Yönetici of (`mine` false). `blockedUntil`: that
   *  room's own block after events left unstarted. Older servers leave both out: only my rooms are listed. */
  rooms: { id: string; title: string; level: number; mine?: boolean; blockedUntil?: string | null }[];
  /** Set only when no room of mine may apply now. */
  blockedUntil: string | null;
};
export type EventForm = {
  room: string;
  category: string;
  theme?: string;
  title: string;
  description: string;
  rules: string;
  coverUrl: string | null;
  startsAt: string;
  minutes: number;
  capacity: number | null;
  reservation: boolean;
  visibility: 'public' | 'room';
  draft?: boolean;
};
export type RoomEventBrief = { id: number; title: string; theme: string; state: 'live' | 'upcoming'; startsAt: string; endsAt: string; startedAt: string | null; came: number };
export type EventQuery = { status?: string; cat?: string; when?: string; sort?: string; following?: boolean; q?: string; skip?: number };
const queryOf = (q: Record<string, string | number | boolean | undefined>) =>
  Object.entries(q)
    .filter(([, v]) => v !== undefined && v !== '' && v !== false)
    .map(([k, v]) => `${k}=${encodeURIComponent(v === true ? '1' : String(v))}`)
    .join('&');
/** The person's time-zone offset in minutes east of UTC (the list's "today" is their own day). */
const tzOf = () => -new Date().getTimezoneOffset();
export const eventList = (q: EventQuery) => call<{ events: EventItem[]; more: boolean }>('GET', `/api/events?${queryOf({ ...q, tz: tzOf() })}`);
export const eventMeta = () => call<EventMeta>('GET', '/api/events/meta');
export const eventOne = (id: number) => call<{ event: EventDetail }>('GET', `/api/events/one?id=${id}`).then((r) => r.event);
export const eventsMine = () => call<{ events: EventItem[]; reserved: EventItem[] }>('GET', '/api/events/mine');
export const eventsOfRoom = (room: string) => call<{ running: EventItem | null; upcoming: EventItem[]; recent: EventItem[] }>('GET', `/api/events/room?room=${encodeURIComponent(room)}`);
export const eventPeople = (id: number) =>
  call<{ reservations: { user: UserCard; status: string; at: string }[]; participants: { user: UserCard; at: string }[] }>('GET', `/api/events/people?id=${id}`);
const eventAct = (path: string, body: object) => call<{ event: EventDetail }>('POST', path, body).then((r) => r.event);
export const applyEvent = (f: EventForm) => eventAct('/api/events', f);
export const editEvent = (id: number, f: EventForm) => eventAct('/api/events/edit', { id, ...f });
export const cancelEvent = (id: number, reason?: string) => eventAct('/api/events/cancel', { id, reason: reason || null });
export const startEvent = (id: number) => eventAct('/api/events/start', { id });
export const endEvent = (id: number) => eventAct('/api/events/end', { id });
export const reserveEvent = (id: number) => eventAct('/api/events/reserve', { id });
export const unreserveEvent = (id: number) => eventAct('/api/events/unreserve', { id });
export const eventHere = (id: number) => call<{ counted: boolean }>('POST', '/api/events/here', { id });
export const remindEvent = (id: number, on: boolean) => eventAct('/api/events/remind', { id, on });
/** My reminders for every event (Ayarlar › Bildirimler › Etkinlik hatırlatmaları), and the kinds sent. */
export const eventReminders = () => call<{ on: boolean; kinds: ReminderKind[] }>('GET', '/api/events/reminders');
export const setEventReminders = (on: boolean) => call<{ on: boolean; kinds: ReminderKind[] }>('POST', '/api/events/reminders', { on });
/** The report of a period (server/api/events.mjs report): applications, places, who came, how events ended. */
export type EventReport = {
  days: number;
  since: string;
  events: number;
  approved: number;
  rejected: number;
  cancelled: number;
  review: number;
  started: number;
  reservations: number;
  attended: number;
  missed: number;
  participants: number;
  /** Came of those with a place, among the events that ended (0–1), or null. */
  attendanceRate: number | null;
  avgParticipants: number | null;
  categories: { id: string; name: string; events: number; reservations: number; participants: number }[];
  ends: Record<'owner' | 'time' | 'room_closed' | 'not_started' | 'admin', number>;
  records: { event: { id: number; title: string }; room: string; action: 'start' | 'end' | 'not_started'; reason: string | null; by: string; at: string }[];
};
/** The rooms I own (one of them with `room`). */
export const eventReport = (days: number, room?: string) =>
  call<{ report: EventReport; rooms: { id: string; title: string; closed: boolean }[] }>('GET', `/api/events/report?${queryOf({ days, room })}`);
export type AdminEvent = EventItem & { rules: string; submittedAt: string | null; rejectReason: string | null };
export const adminEvents = (status: string, q = '', skip = 0) =>
  call<{ events: AdminEvent[]; counts: { review: number; upcoming: number; live: number }; more: boolean }>('GET', `/api/admin/events?${queryOf({ status, q, skip })}`);
export const reviewEvent = (id: number, approve: boolean, reason?: string) => eventAct('/api/admin/events/review', { id, approve, reason });
export const removeEvent = (id: number, reason: string) => eventAct('/api/admin/events/remove', { id, reason });
export type AdminEventCategory = EventCategory & { sort: number; active: boolean; used?: number };
export const adminEventCategories = () => call<{ categories: AdminEventCategory[] }>('GET', '/api/admin/events/categories').then((r) => r.categories);
export const saveEventCategory = (c: Partial<AdminEventCategory> & { name: string }) =>
  call<{ category: AdminEventCategory }>('POST', '/api/admin/events/categories', c).then((r) => r.category);
export const removeEventCategory = (id: string) => call<{ removed: boolean }>('POST', '/api/admin/events/categories/remove', { id });
export const adminEventReport = (days: number) => call<{ report: EventReport }>('GET', `/api/admin/events/report?days=${days}`).then((r) => r.report);

// Bağlar (server/api/bonds.mjs). `partner` is the other person as the asker (or the profile owner) sees it.
export type ServerBond = {
  id: number; kind: string; label: string; status: 'pending' | 'active' | 'refused' | 'expired' | 'withdrawn' | 'ended'; requester: boolean;
  partner: UserCard; price: number; score: number; level: number; nextLevelAt: number | null; createdAt: string; expiresAt: string; since: string | null;
  /** Güncelleme 7 (an older server sends none): days since the last gift either way, days before a quiet bond ends. */
  quietDays?: number | null; endsInDays?: number | null;
  /** İlişki (a Çift bond, server/api/relationships.mjs; an older server sends none): whether it is the two's relationship, the proposal's gift and note. */
  relationship?: boolean; proposalGift?: { id: string; name: string } | null; note?: string | null;
  /** Faz 2: the relationship's Kalp Seviyesi and İDP, to its two people only. */
  heartLevel?: number; xp?: number;
};
/**
 * `lv=20` on every bond route: the server sends a bond's real points and next step (the bar is drawn from the
 * server's 20 steps, levelFloor). Without it the server moves them for the f9671d9 APK's ten compiled steps.
 */
const BOND_LV = 'lv=20';
/**
 * 50 a page from `offset`; `next`: the next page's offset (null at the end; an older server sends none). `mine`: on
 * someone else's first page, my own bonds with them, whichever page they are on (an older server sends none).
 */
export const bonds = (user?: string, offset = 0) => {
  const q = [user ? `user=${encodeURIComponent(user)}` : '', offset > 0 ? `offset=${offset}` : '', BOND_LV].filter(Boolean).join('&');
  return call<{ hidden: boolean; bonds: ServerBond[]; mine?: ServerBond[]; total?: number; next?: number | null }>('GET', `/api/bonds?${q}`);
};
export const bondRequests = () => call<{ incoming: ServerBond[]; outgoing: ServerBond[] }>('GET', `/api/bonds/requests?${BOND_LV}`);
/** `price`: the bond gift's price this phone showed; another one now is a 409 price_changed and nothing is taken. */
export const requestBond = (to: string, kind: string, ref = newRef(), room?: string, price?: number, extra: { gift?: string; note?: string } = {}) =>
  call<{ user: ServerUser; replay: boolean; bond: ServerBond }>('POST', `/api/bonds/request?${BOND_LV}`, { to, kind, ref, ...(room ? { room } : {}), ...(price !== undefined ? { price } : {}), ...extra });
export const respondBond = (id: number, accept: boolean) => call<{ bond: ServerBond }>('POST', `/api/bonds/respond?${BOND_LV}`, { id, accept }).then((r) => r.bond);
export const withdrawBond = (id: number) => call<{ bond: ServerBond }>('POST', `/api/bonds/withdraw?${BOND_LV}`, { id }).then((r) => r.bond);
export const endBond = (id: number) => call<{ bond: ServerBond }>('POST', `/api/bonds/end?${BOND_LV}`, { id }).then((r) => r.bond);
export const bondsAmong = (ids: string[]) =>
  call<{ bonds: { a: string; b: string; kind: string; level: number; relationship?: boolean; heartLevel?: number | null }[] }>('POST', '/api/bonds/among', { ids }).then((r) => r.bonds);
export const setBondsHidden =(hidden: boolean) => call<{ hidden: boolean }>('POST', '/api/bonds/privacy', { hidden }).then((r) => r.hidden);

// --- İlişki (server/api/relationships.mjs) -------------------------------------------------------------------
/** Parsed defensively in lib/live/relationships: every field may be missing from an older or odd answer. */
export type ServerRelationshipMe = { relationship?: unknown; incoming?: unknown; outgoing?: unknown; prefs?: unknown; rules?: unknown };
export const relationshipMe = () => call<ServerRelationshipMe>('GET', '/api/relationships/me');
export const relationshipOf = (user: string) => call<{ relationship?: unknown }>('GET', `/api/relationships/of?user=${encodeURIComponent(user)}`);
export const relationshipEndPreview = (id: number) => call<{ preview?: unknown }>('GET', `/api/relationships/end-preview?id=${id}`);
export const relationshipPrefs = () => call<{ prefs?: unknown; shared?: unknown }>('GET', '/api/relationships/prefs');
export const setRelationshipPrefs = (patch: Record<string, boolean>) => call<{ prefs?: unknown; shared?: unknown }>('PATCH', '/api/relationships/prefs', patch);
export const relationshipLevels = () => call<{ levels?: unknown[] }>('GET', '/api/relationships/levels');
export const relationshipVisit = () => call<{ visited?: boolean }>('POST', '/api/relationships/visit', {});
export const relationshipCelebrated = (id: number, level: number) => call<{ seen?: number }>('POST', '/api/relationships/celebrated', { id, level });
export const relationshipXp = (offset = 0) => call<{ events?: unknown; next?: unknown }>('GET', `/api/relationships/xp?offset=${offset}`);
export const relationshipRankings = (board: string, offset = 0) => call<Record<string, unknown>>('GET', `/api/relationships/rankings?board=${encodeURIComponent(board)}&offset=${offset}`);
// İlişki Merkezi's contents (Faz 4): Anılarımız, the couple's cover and motto, Koleksiyonumuz.
export const relationshipMemories = (offset = 0, user?: string) =>
  call<{ memories?: unknown; next?: unknown }>('GET', `/api/relationships/memories?offset=${offset}${user ? `&user=${encodeURIComponent(user)}` : ''}`);
export const writeRelationshipMemory = (text: string, cover: string, ref = newRef()) => call<{ memory?: unknown }>('POST', '/api/relationships/memories', { text, cover, ref });
export const approveRelationshipMemory = (id: number) => call<{ memory?: unknown }>('POST', '/api/relationships/memories/approve', { id });
export const deleteRelationshipMemory = (id: number) => call<{ deleted?: boolean }>('POST', '/api/relationships/memories/delete', { id });
export const askRelationshipProfile = (change: { cover?: string; motto?: string }) => call<{ profile?: unknown }>('POST', '/api/relationships/profile', change);
export const answerRelationshipProfile = (yes: boolean) => call<{ profile?: unknown }>('POST', '/api/relationships/profile/answer', { yes });
export const relationshipCollection = () => call<Record<string, unknown>>('GET', '/api/relationships/collection');
/** Faz 5: which of these (seated) people are couples showing the mic link (server ids). */
export const relationshipPairs = (users: string[]) => call<{ pairs?: unknown }>('GET', `/api/relationships/pairs?users=${users.map(encodeURIComponent).join(',')}`);

/**
 * `opts.price`: what a message costs me as the chat shows it (0 too: free, or not read yet). When it would be paid at
 * another price, the server refuses it (409 price_changed, movedPrice) and takes nothing.
 */
export const sendDm = (to: string, text: string, ref = newRef(), image?: string, event?: number, opts: { replyTo?: number; paid?: boolean; price?: number; voice?: string } = {}) =>
  call<{ message: DirectMessage; replay: boolean }>('POST', '/api/messages', {
    to,
    text,
    ref,
    ...(image && { image }),
    ...(event && { event }),
    ...(opts.replyTo && { replyTo: opts.replyTo }),
    ...(opts.paid && { paid: true }),
    ...(opts.price !== undefined && { price: opts.price }),
    ...(opts.voice && { voice: opts.voice }),
  }).then((r) => r.message);
/** Takes my message back (within 2 minutes; never one that carried money): POST /api/messages/unsend. */
export const unsendDm = (id: number) => call<{ message: DirectMessage }>('POST', '/api/messages/unsend', { id }).then((r) => r.message);
/** Opens a paid photo at the price its card showed: POST /api/messages/open (the coins become her diamonds). */
export const openPaidPhoto = (id: number, price: number) => call<{ message: DirectMessage; coins: number }>('POST', '/api/messages/open', { id, price });
export const dmThread = (peer: string) => call<{ messages: DirectMessage[] }>('GET', `/api/messages?with=${encodeURIComponent(peer)}`).then((r) => r.messages);
/** My chat list. Dec 2026 servers add `deletedUpTo` (a chat I deleted, on any phone: its lines up to that id) and `pinMax`. */
export const conversations = () => call<{ conversations: ServerConversation[]; deletedUpTo?: Record<string, number>; pinMax?: number }>('GET', '/api/conversations');
/** Sohbeti sabitle / kaldır (only my list). 409 pin_max past the limit. */
export const pinConversation = (peer: string, pin: boolean) => call<{ pinned: boolean }>('POST', '/api/conversations/pin', { with: peer, pin });
/** Sohbetleri sil, only from my list (1–200 at once); the other person keeps theirs. */
export const deleteConversations = (peers: string[]) => call<{ deleted: number }>('POST', '/api/conversations/delete', { with: peers });
export const markDmRead = (peer: string) => call<{ read: number }>('POST', '/api/messages/read', { with: peer });
/**
 * A refusal the app made before sending (lib/contact-filter), for the moderators' count: the kind, the place, the
 * refused text (the server keeps its first 500 characters; staff read it on an automatic mute's evidence) and, in a
 * room's chat, the room, in a private one whom it was written to (its server id). It counts towards the automatic mute too; the answer (tries left, or that the mute began)
 * goes to the contact filter's note.
 */
export async function countContactRefusal(category: string, place: string, text?: string, room?: string, to?: string | null) {
  const r = await call<{ counted: boolean } & ContactStrike>('POST', '/api/contact/refusals', {
    category,
    place,
    ...(text ? { text: text.slice(0, 4000) } : {}),
    ...(room ? { room } : {}),
    ...(to ? { to } : {}),
  });
  noteContactStrike(r);
  return r;
}

export const earnings = () => call<ServerEarnings>('GET', '/api/wallet/earnings');
/** An in-app purchase paid with coins (VIP, store items, game entries): the server takes the coins once. */
export const spend = (amount: number, reason: string, ref = newRef()) => call<{ user: ServerUser; replay: boolean }>('POST', '/api/wallet/spend', { amount, reason, ref });
/**
 * A shop buy at the price this phone showed (and, for a Rütbe tier, the days it showed): POST /api/shop/buy. A moved
 * price or tier is a 409 price_changed (nothing taken); the server charges its own price.
 */
export const shopBuy = (sku: string, price: number, days?: number, ref = newRef()) =>
  // `days` 0 (for good) is sent as well: a buy without days is one that showed the compiled row (server economy.mjs).
  call<{ user: ServerUser; replay: boolean; economy: unknown }>('POST', '/api/shop/buy', { sku, price, ...(days !== undefined ? { days } : {}), ref });
/**
 * Mağaza hediyesi (server/api/economy.mjs): `sku` for `to` at the price and days (0: for good) this phone showed, with an
 * optional note. My coins pay as for my own buy; the item goes into their Çantam. A moved price is a 409 price_changed.
 */
export const shopGift = (sku: string, to: string, price: number, days: number, note: string | undefined, ref = newRef()) =>
  call<{ user: ServerUser; replay: boolean; gift: { to: string; name: string } | null; economy: unknown }>('POST', '/api/shop/gift', { sku, to, price, days, ...(note ? { note } : {}), ref });
/**
 * What I own, until when and where each came from (Çantam, lib/bag-core parses it); reading it also gives me the
 * level rewards I've reached (server/api/level-rewards.mjs).
 */
export const economy = () => call<unknown>('GET', '/api/economy');
/** Rütbe ayrıcalıklarım (server/api/rank-privileges.mjs): my Rütbe and each right's state now (lib/rank-core parses it). */
export const rankPrivileges = () => call<unknown>('GET', '/api/ranks/me/privileges');
/** What each Rütbe tier gets of every right (the Rütbe page's grid). */
export const rankMatrix = () => call<unknown>('GET', '/api/ranks/privilege-matrix');
/** Rütbe Emojileri (server/api/rank-emoji.mjs): the 20, which my Rütbe opens, the tier each opens at. */
export const rankEmoji = () => call<unknown>('GET', '/api/ranks/emoji');
/** One of them in a room: the server checks and tells the room (`seat`: over my mic, else a chat line). */
export const roomRankEmoji = (room: string, id: string, seat: boolean) => call<{ ok: true }>('POST', '/api/rooms/rank-emoji', { room, id, seat });
/** My Rütbe choices: on/off per right and the username style, with the styles my tier opens. */
export const rankPrefs = () => call<unknown>('GET', '/api/ranks/me/preferences');
/**
 * Hareketli profil fotoğrafı (server/api/rank-media.mjs; lib/rank-media parses the answers): mine as my settings show it,
 * made from my uploaded video or GIF ('animsrc'), or taken off.
 */
export const animatedAvatar = () => call<unknown>('GET', '/api/me/animated-avatar');
export const setAnimatedAvatar = (url: string) => call<unknown>('POST', '/api/me/animated-avatar', { url });
export const removeAnimatedAvatar = () => call<unknown>('POST', '/api/me/animated-avatar/remove', {});
/** Changes some of them: `prefs` { RANK_X: true/false }, `choices` { nameStyle: key | null }. */
export const saveRankPrefs = (body: { prefs?: Record<string, boolean>; choices?: { nameStyle?: string | null; entryMusic?: string | null } }) => call<unknown>('PATCH', '/api/ranks/me/preferences', body);
/**
 * Kişiselleştirilmiş giriş efekti (server/api/rank-custom-entry.mjs; lib/rank-core parseCustomEntryState): mine, a new
 * request (waits for staff), removing it.
 */
export const customEntry = () => call<unknown>('GET', '/api/ranks/me/custom-entry');
export const saveCustomEntry = (body: { template: string; color: string; line: string }) => call<unknown>('POST', '/api/ranks/me/custom-entry', body);
export const removeCustomEntry = () => call<unknown>('POST', '/api/ranks/me/custom-entry/remove', {});
/**
 * Özel oda karşılama mesajı (server/api/rank-room-welcome.mjs; lib/room-welcome parses the answers): the room's
 * welcome for its owner and Süper Yönetici, writing or turning it on (the Rütbe right's), turning it off or removing it,
 * and the newcomer's own one, asked once on entry (null when there's none to show).
 */
export const roomWelcome = (room: string) => call<unknown>('GET', `/api/rooms/welcome?room=${encodeURIComponent(room)}`);
export const saveRoomWelcome = (room: string, body: { text?: string; enabled?: boolean }) => call<unknown>('POST', '/api/rooms/welcome', { room, ...body });
export const removeRoomWelcome = (room: string) => call<unknown>('POST', '/api/rooms/welcome/remove', { room });
export const takeRoomWelcome = (room: string) => call<unknown>('POST', '/api/rooms/welcome/take', { room });
/**
 * Oda mesaj çevirisi (server/api/rank-translate.mjs): `text` in Turkish, with the Rütbe's daily quota left (null when
 * unknown). `opId`: once per tap (a retry uses no second quota). Refused with the server's sentence.
 */
export const translateText = (text: string, opId = `tr-${newRef()}`) =>
  call<{ text: string; from: string | null; cached: boolean; remaining: number | null }>('POST', '/api/translate', { text, place: 'room', opId });
/**
 * Aile mesaj çevirisi (the same route, place 'family'): the server reads the line `messageId` of my family itself and
 * answers it in Turkish; its own daily Rütbe quota. Refused with the server's sentence.
 */
export const translateFamilyLine = (messageId: string, opId = `tr-${newRef()}`) =>
  call<{ text: string; from: string | null; cached: boolean; remaining: number | null }>('POST', '/api/translate', { messageId, place: 'family', opId });
/** Wears a shop item I own in its slot, or takes it off (sku null); others see it in GET /api/looks. */
export const equipShop = (slot: string, sku: string | null) => call<{ economy: unknown }>('POST', '/api/shop/equip', { slot, sku });
/** Çevir. `usdTry`: the rate the screen showed; the server never gives less than it, and answers 409 rate_changed
 *  (nothing taken) when its own rate is lower now. */
/** `usdTry` and `coinValueTl`: what the screen worked with (server/api/index.mjs refuses an amount it can't keep). */
export const exchange = (diamonds: number, ref = newRef(), usdTry?: number, coinValueTl?: number, diamondsPerUsd?: number) =>
  call<{ user: ServerUser; replay: boolean; coins: number }>('POST', '/api/wallet/exchange', {
    diamonds,
    ref,
    ...(usdTry === undefined ? {} : { usdTry }),
    ...(coinValueTl === undefined ? {} : { coinValueTl }),
    ...(diamondsPerUsd === undefined ? {} : { diamondsPerUsd }),
  });

// Gizlilik, who may reach me and Arkadaşlarım (server/api/privacy.mjs); call history, heart points, the call figures and
// the call task (server/api/call-log.mjs).
export type ServerPrivacy = {
  profilePublic: boolean;
  showOnline: boolean;
  showLastSeen: boolean;
  showCurrentRoom: boolean;
  dmFrom: 'everyone' | 'following' | 'mutual';
  callsFrom: 'everyone' | 'following' | 'nobody';
  invitesFrom: 'everyone' | 'following' | 'nobody';
  voiceCalls: boolean;
  videoCalls: boolean;
  /** Hemen Tanış (server/api/match-rings.mjs): a waiting streamer's card comes to me, a man. An older server doesn't say. */
  matchCards?: boolean;
  messagePush: boolean;
  pushCloseOnly: boolean;
  /** Profil izleri (server/api/profile-marks.mjs): others may leave a mark on my photo; an older server sends none. */
  profileMarks?: boolean;
  /** Who may (Kimler profilime iz bırakabilir): nobody is profileMarks off; a server before it sends none. */
  marksFrom?: 'everyone' | 'following' | 'nobody';
  /** Gizlilik › "Adım genel duyurularda görünmesin": global gifts I send or receive name me "Bir kullanıcı". An older
   *  server doesn't say. */
  globalHideName?: boolean;
  /** Gizlilik › "Sessiz ziyaret" (on at first): reads true only while I have the right. An older server doesn't say. */
  silentVisit?: boolean;
  /** VIP ayrıcalıklarım: my VIP level's icon on my photo and its colored ring, for others (on at first). */
  vipIcon?: boolean;
  vipFrame?: boolean;
  /** "Ana Sayfa'da öne çıkma" (Yankı): my Yankı level lifts me on Ana Sayfa (on at first). */
  discoverBoost?: boolean;
};
/** Otomatik mesaj's choices (server/api/auto-chat.mjs, saved with the privacy settings); lib/live/auto-chat reads them. */
export type AutoChoices = { autoReceive?: boolean; autoOpener?: boolean; autoOpenerSeen?: boolean; autoSend?: boolean };
export const updateAutoChoices = (patch: AutoChoices) => call<{ privacy: ServerPrivacy & AutoChoices }>('PATCH', '/api/me/privacy', patch);
export const myPrivacy = () => call<{ privacy: ServerPrivacy }>('GET', '/api/me/privacy').then((r) => r.privacy);
/** With the Gizlilik rights I have (`perks`, 26 Nov 2026; none from an older server). */
export const myPrivacyAll = () => call<{ privacy: ServerPrivacy; perks?: unknown; perkLevels?: unknown }>('GET', '/api/me/privacy');
/** Changes some settings; the answer is all of them as the server has them now. */
export const updatePrivacy = (patch: Partial<ServerPrivacy>) => call<{ privacy: ServerPrivacy }>('PATCH', '/api/me/privacy', patch).then((r) => r.privacy);
// Ayarlar › Bildirimler on the account (server/api/notify-prefs.mjs); lib/notify-prefs parses the answers.
export const notifyPrefs = () => call<{ notify?: unknown }>('GET', '/api/me/notify').then((r) => r.notify);
/** Changes some switches or the snooze (snoozeHours 0 ends it); the answer is all of them as the server has them now. */
export const setNotifyPrefs = (patch: { social?: boolean; live?: boolean; invites?: boolean; agency?: boolean; snoozeHours?: number }) =>
  call<{ notify?: unknown }>('PATCH', '/api/me/notify', patch).then((r) => r.notify);
/** My own level drops, newest first (server/api/levels-admin.mjs); lib/level-drop-notices parses them. */
export const myLevelDrops = () => call<{ drops?: unknown }>('GET', '/api/levels/drops').then((r) => r.drops);
/** Someone I follow or who follows me; `online` and `lastSeenAt` only as far as they (and I) show them. */
export type ServerFriend = UserCard & { iFollow: boolean; followsMe: boolean; online: boolean; lastSeenAt: string | null };
export const myFriends = () => call<{ friends: ServerFriend[] }>('GET', '/api/me/friends').then((r) => r.friends);
/** A finished call (status: ended = answered, missed, declined, cancelled by the caller). */
export type ServerCallLog = {
  id: number;
  mode: 'voice' | 'video';
  outgoing: boolean;
  status: 'ended' | 'missed' | 'declined' | 'cancelled';
  seconds: number;
  coins: number;
  iPay: boolean;
  iEarn: boolean;
  other: UserCard;
  at: string;
};
/** My calls both ways, newest first; `next` is the `before` of the next page (null: no more). */
export const myCalls = (before?: number) => call<{ calls: ServerCallLog[]; next: number | null }>('GET', `/api/me/calls${before ? `?before=${before}` : ''}`);
export const clearMyCalls = () => call<{ cleared: boolean }>('POST', '/api/me/calls/clear', {});
/** Heart points with each person I share any (most first). */
export const myHearts = () => call<{ hearts: { id: string; points: number; level: number }[] }>('GET', '/api/me/hearts').then((r) => r.hearts);
/** This week's paid calls and matches I earned from: how many, their paid minutes, the diamonds. */
export type ServerCallStats = { calls: number; minutes: number; diamonds: number };
export const myCallStats = () => call<{ week: ServerCallStats }>('GET', '/api/me/call-stats').then((r) => r.week);
/** Görevler › "1 görüntülü arama yap" today, as the server counts it. */
/** `items`: what the task also puts in Çantam (Görev ödülleri, server/api/task-rewards.mjs; older servers leave it out). */
export type ServerCallTask = { goal: number; done: number; reward: number; minSeconds: number; claimed: boolean; items?: unknown };
export const myCallTask = () => call<{ task: ServerCallTask }>('GET', '/api/me/call-task').then((r) => r.task);
export const claimCallTask = () =>
  call<{ user: ServerUser; replay: boolean; task: ServerCallTask; backpack?: { giftId: string; count: number } | null; items?: unknown }>('POST', '/api/me/call-task/claim', {});
// Room social (server/api/room-social.mjs): mic invites, the room poll, upcoming events, my rooms, follower invites.
export type MicInviteStatus = 'pending' | 'accepted' | 'declined' | 'expired' | 'failed' | 'cancelled';
/** `expiresIn`: ms left to answer by the server's clock (0 once answered); `seat` null: any free mic. */
export type ServerMicInvite = { id: number; room: string; from: { id: string; name: string }; to: { id: string; name: string }; seat: number | null; status: MicInviteStatus; note: string; expiresIn: number; createdAt: string };
export const roomMicInvites = (room: string) => call<{ invites: ServerMicInvite[] }>('GET', `/api/rooms/invites?room=${encodeURIComponent(room)}`).then((r) => r.invites);
export const sendMicInvite = (room: string, user: string, seat?: number) => call<{ invite: ServerMicInvite }>('POST', '/api/rooms/invite', { room, user, ...(seat === undefined ? {} : { seat }) }).then((r) => r.invite);
export const answerMicInvite = (id: number, accept: boolean, seat?: number) =>
  call<{ invite: ServerMicInvite }>('POST', '/api/rooms/invite/answer', { id, accept, ...(seat === undefined ? {} : { seat }) }).then((r) => r.invite);
/** `votes` / `total` are null while the poll hides its results from me (not live, I haven't voted, still open). */
export type ServerPoll = { id: number; room: string; question: string; options: { text: string; votes: number | null }[]; total: number | null; myVote: number | null; live: boolean; endsIn: number; closed: boolean; by: { id: string; name: string } };
export const roomPoll = (room: string) => call<{ poll: ServerPoll | null }>('GET', `/api/rooms/poll?room=${encodeURIComponent(room)}`).then((r) => r.poll);
// Oyun masası, the room's free game table (server/api/tables.mjs); lib/tables/view reads the answer.
export type TableAction = 'open' | 'join' | 'start' | 'move' | 'again' | 'leave' | 'close';
export type TableExtra = { game?: string; options?: Record<string, number>; seat?: number; move?: Record<string, number | string> };
export type TableAnswer = { brief?: unknown; table?: unknown };
export const roomTable = (room: string, watch: boolean) => call<TableAnswer>('GET', `/api/tables?room=${encodeURIComponent(room)}${watch ? '&watch=1' : ''}`);
export const roomTableAction = (room: string, action: TableAction, extra: TableExtra = {}) => call<TableAnswer>('POST', '/api/tables', { room, action, ...extra });
export const startRoomPoll = (room: string, p: { question: string; options: string[]; seconds: number; live: boolean }) => call<{ poll: ServerPoll }>('POST', '/api/rooms/poll', { room, ...p }).then((r) => r.poll);
export const voteRoomPoll = (id: number, option: number) => call<{ poll: ServerPoll }>('POST', '/api/rooms/poll/vote', { id, option }).then((r) => r.poll);
export const closeRoomPoll = (id: number) => call<{ poll: ServerPoll }>('POST', '/api/rooms/poll/close', { id }).then((r) => r.poll);
export type UpcomingEvent = { id: number; title: string; when: string; type: string; room: { id: string; title: string }; attendees: number; going: boolean; createdAt: string };
export const upcomingEvents = () => call<{ events: UpcomingEvent[] }>('GET', '/api/rooms/events/upcoming').then((r) => r.events);
export const joinedRooms = () => call<{ rooms: ServerRoom[] }>('GET', '/api/rooms/joined').then((r) => r.rooms);
/** Yönetici olduğum odalar: the rooms I'm staff of, raw (lib/managed-rooms parseManaged reads it). */
export const managedRooms = () => call<unknown>('GET', '/api/rooms/managed');
/** Opens a room I'm staff of while it rests (its owner away): it opens as the owner's room. `opened`: false when it
 *  was already open (another admin was quicker), which is fine too. */
export const openManagedRoom = (room: string) => call<{ opened: boolean; room: ServerRoom }>('POST', '/api/rooms/open', { room });
/** `waitMs`: how long until the room's account may invite its followers again (0: now). */
export type FollowerInviteInfo = { count: number; lastAt: string | null; waitMs: number };
export const followerInviteInfo = (room: string) => call<FollowerInviteInfo>('GET', `/api/rooms/invite-followers?room=${encodeURIComponent(room)}`);
export const inviteFollowers = (room: string) => call<FollowerInviteInfo & { sent: number }>('POST', '/api/rooms/invite-followers', { room });
/** `kind: 'open'`: not an invite, a room I follow that opened (server/api/room-follow.mjs). */
export type FollowerRoomInvite = { id: number; kind?: 'open'; room: { id: string; title: string }; host: { id: string; name: string }; at: string };
export const myRoomInvites = () => call<{ invites: FollowerRoomInvite[] }>('GET', '/api/me/room-invites').then((r) => r.invites);
// Other people's profiles (server/api/profiles.mjs): levels, personal extras, the album and the Vitrin.
/** Cömertlik and Yankı levels as the server counts them (it never sends someone else's points); null: a level its
 *  owner hides ("Seviyeyi Gizle", a VIP right). */
export type Levels = { wealth: number | null; charm: number | null };
/** What a person filled in about themselves; null or [] when they didn't. */
export type ServerExtras = { height: number | null; weight: number | null; job: string | null; languages: string[]; zodiac: string | null; tags: string[]; relationship: string | null; education: string | null; slogan: string | null; country: string | null };
export type AlbumPhoto = { id: number; url: string };
/** What GET /api/user also carries for the profile screen (missing from an older server). Friends: people who follow
 *  each other. `levelsHidden`: on my own profile only, which of my levels others don't see now. */
export type ProfileMore = {
  levels: Levels;
  friends: number;
  giftsReceived: number;
  staff: 'admin' | 'moderator' | null;
  extras: ServerExtras;
  photos: AlbumPhoto[];
  levelsHidden?: { wealth: boolean; charm: boolean };
};
/** Vitrin: catalog gifts received (by id), the entry effects owned now (shop skus), medals and titles earned. */
export type Showcase = { gifts: { id: string; count: number }[]; entries: string[]; medals: string[]; titles: string[] };
export const showcase = (id: string) => call<Showcase>('GET', `/api/user/showcase?id=${encodeURIComponent(id)}`);
/** Kimlik ve yüz doğrulaması (server/api/verify.mjs). Unchecked: lib/verify-core parseVerifyState / parseCheck. */
export const verifyState = () => call<unknown>('GET', '/api/verify');
/** Opens the provider's page for `kind` under the consent text's version the screen showed (409 consent_changed). */
/** `client`: platform, app version and browser ("android 1.2.5 com.android.chrome"); an older server ignores it. */
export const verifyStart = (kind: 'id' | 'face', consent: string, client?: string) =>
  call<{ url?: unknown; check?: unknown }>('POST', '/api/verify/start', { kind, consent, ...(client && { client }) });
/** Back from the provider's page: the server asks the provider now. */
export const verifyRefresh = (kind: 'id' | 'face') => call<{ check?: unknown; verified?: unknown; idVerified?: unknown }>('POST', '/api/verify/refresh', { kind });
/** Consent withdrawn: my checks of that kind and the provider's copy go. */
export const verifyWithdraw = (kind: 'id' | 'face') => call<unknown>('POST', '/api/verify/withdraw', { kind });
/** Özel albüm (server/api/private-album.mjs): someone's album as I may see it. Unchecked: lib/private-album-core parseAlbum. */
export const privateAlbum = (id: string) => call<unknown>('GET', `/api/user/private-album?id=${encodeURIComponent(id)}`);
/** Adds a photo already in the storage (kind 'private') to my album; the answer is my album. */
export const addPrivatePhoto = (url: string) => call<unknown>('POST', '/api/me/private-album', { url });
/** Takes a photo out of my album (its file goes); the answer is my album. */
export const removePrivatePhoto = (id: number) => call<unknown>('POST', '/api/me/private-album/remove', { id });
/** Opens `user`'s album for the price the screen showed (409 price_changed with the price now when it moved). */
export const unlockPrivateAlbum = (user: string, price: number, ref: string) =>
  call<{ album: unknown; user: ServerUser; replay: boolean; coins: number }>('POST', '/api/user/private-album/unlock', { user, price, ref });
/** Ses tanıtımı: a clip already in the storage (kind 'voice', an .m4a); the server reads and checks it. Unchecked answer. */
export const saveVoice = (url: string) => call<{ voice: unknown }>('POST', '/api/me/voice', { url }).then((r) => r.voice);
/** Takes my clip off my profile (its file goes). */
export const removeVoice = () => call<{ voice: null }>('POST', '/api/me/voice/remove', {});
/** Only the fields sent change; null, '' or [] clears one. Hiding a level needs VIP (403 otherwise). */
export type ExtrasPatch = Partial<ServerExtras> & { genderHidden?: boolean; hideWealth?: boolean; hideCharm?: boolean };
export const saveExtras = (p: ExtrasPatch) =>
  call<{ extras: ServerExtras & { genderHidden: boolean; hideWealth: boolean; hideCharm: boolean } }>('PATCH', '/api/me/extras', p).then((r) => r.extras);
/** Albüm: a photo already in the storage (kind 'album'); the answer is my album, newest first. */
export const addAlbumPhoto = (url: string) => call<{ photos: AlbumPhoto[] }>('POST', '/api/me/photos', { url }).then((r) => r.photos);
export const removeAlbumPhoto = (id: number) => call<{ photos: AlbumPhoto[] }>('POST', '/api/me/photos/remove', { id }).then((r) => r.photos);
// Destek talepleri (server/api/support.mjs): my tickets and their threads; staff answer them in Yönetim › Destek.
// Staff lines reach me as 'support', never with a name. Evidence photos go up first (lib/live/profile uploadPhoto 'ticket').
export type ServerTicketStatus = 'open' | 'answered' | 'reopened' | 'closed';
/** `ai`: the AI's answer (server/api/support-ai.mjs); for me its text starts with lib/support-tickets AI_PREFIX, and to staff `by.id` is null. */
/** `action`: a button under a support answer (server/api/support-actions.mjs), a key; older servers send none. */
export type ServerTicketLine = { id: string; from: 'user' | 'support'; text: string; createdAt: string; ai?: boolean; action?: unknown; by?: { id: string | null; name: string } };
export type ServerTicket = {
  id: string; number: string; category: string; feedback: boolean; text: string; photos: string[]; status: ServerTicketStatus;
  createdAt: string; updatedAt: string; closedAt: string | null; messages: ServerTicketLine[];
  /** The AI may answer it; `human`: it went to staff, so the AI writes no more (older servers: neither). */
  ai?: boolean; human?: boolean;
};
/** A ticket as staff see it: whose it is, who closed it, and in the queue how many lines and the last one. */
export type StaffTicket = ServerTicket & {
  user: { id: string; name: string; username: string | null; since: string }; closedBy: string | null;
  lines?: number; last?: { from: 'user' | 'support'; text: string; createdAt: string } | null;
};
export type StaffQueue = 'waiting' | 'answered' | 'closed';
/** `ai`: a ticket opened now may be answered by AI; the form says so and the person can ask for staff only. */
export const myTickets = () => call<{ tickets: ServerTicket[]; open: number; maxOpen: number; ai?: boolean }>('GET', '/api/support/tickets');
export const openTicket = (t: { category: string; text: string; photos?: string[]; feedback?: boolean; ai?: boolean }, ref = newRef()) =>
  call<{ ticket: ServerTicket; replay: boolean }>('POST', '/api/support/tickets', { ...t, ref }).then((r) => r.ticket);
export const replyTicket = (id: string, text: string) => call<{ ticket: ServerTicket }>('POST', '/api/support/reply', { id, text }).then((r) => r.ticket);
/** Staff only from here on: the AI writes no more on it. */
export const ticketToStaff = (id: string) => call<{ ticket: ServerTicket }>('POST', '/api/support/human', { id }).then((r) => r.ticket);
export const closeTicket = (id: string) => call<{ ticket: ServerTicket }>('POST', '/api/support/close', { id }).then((r) => r.ticket);
/** Staff only (403 otherwise). */
export const staffTickets = (status: StaffQueue) => call<{ tickets: StaffTicket[]; waiting: number }>('GET', `/api/admin/support?status=${status}`);
export const staffTicket = (id: string) => call<{ ticket: StaffTicket }>('GET', `/api/admin/support/ticket?id=${encodeURIComponent(id)}`).then((r) => r.ticket);
export const staffReply = (id: string, text: string, close = false) => call<{ ticket: StaffTicket }>('POST', '/api/admin/support/reply', { id, text, close }).then((r) => r.ticket);
export const staffTicketStatus = (id: string, status: 'open' | 'answered' | 'closed') =>
  call<{ ticket: StaffTicket }>('POST', '/api/admin/support/status', { id, status }).then((r) => r.ticket);

/** Verilerimin kopyası (server/api/my-data.mjs, UK GDPR right of access): once in 24 hours; 429 export_wait (data.nextAt) after that. */
export const myDataExport = () => call<{ format: string; generatedAt: string } & Record<string, unknown>>('GET', '/api/me/export');

/** Günlük harcama limiti (server/api/spend-limit.mjs). `limit` null: none; `next`: a raise or a lift waiting its hours. */
export type ServerSpendLimit = { limit: number | null; next: { limit: number | null; at: string } | null; spentToday: number; left: number | null; day: string; resetsAt: string; raiseHours: number };
export const spendLimit = () => call<ServerSpendLimit>('GET', '/api/me/spend-limit');
/** 0 lifts it. Lower applies now; higher (or 0) after `raiseHours`. */
export const setSpendLimit = (limit: number) => call<ServerSpendLimit & { applied: 'now' | 'later' }>('POST', '/api/me/spend-limit', { limit });

/** Çantam (server/api/backpack.mjs): free gifts from rewards. `sources`: what each reward puts in now. */
export type BackpackItem = { giftId: string; count: number; source: string; label: string };
export type BackpackSource = { key: string; label: string; giftId: string; count: number };
export type ServerBackpack = { items: BackpackItem[]; sources: BackpackSource[] };
export const backpack = () => call<ServerBackpack>('GET', '/api/backpack');
/** A free gift from my backpack in a server room: no coins; 409 bag_short when there aren't enough. */
export const backpackSend = (to: string, giftId: string, count: number, room: string, ref = newRef(), batch?: GiftBatch) =>
  call<{ user: ServerUser; replay: boolean; total: number; items: BackpackItem[] }>('POST', '/api/backpack/send', { to, giftId, count, room, ref, ...(batch && { batch }) });

/** Coins Bank (server/api/jeton.mjs). `mine`: this account is a Coins Bank. Blocks either way are left out. */
/** One side of a transfer; publicNo: the number on their profile (a server before Dec 2026: none). */
export type JetonPerson = { id: string; name: string | null; publicNo?: string | null };
export type JetonTransfer = {
  id: number;
  kind: 'bank_sale' | 'diamond_sale' | 'diamond_sale_reverse' | 'wholesale' | 'wholesale_reverse' | 'admin_load' | 'admin_reverse';
  from: JetonPerson | null;
  to: JetonPerson;
  coins: number;
  diamonds: number | null;
  valueTl: number | null;
  paymentRef: string | null;
  note: string | null;
  createdAt: string;
  /** The row that gave it back (a diamond sale returned), if any. */
  returnedBy?: number | null;
};
export const jetonBanks = () => call<{ banks: UserCard[]; mine?: boolean }>('GET', '/api/jeton/banks');
/** `kinds=3`: wholesale take-backs and diamond sale returns too (an older APK doesn't get them: it has no line for them). */
export const jetonTransfers = () => call<{ rows: JetonTransfer[] }>('GET', '/api/jeton/transfers?kinds=3').then((r) => r.rows);
/** A diamond sale that reached my Coins Bank (server jeton.mjs GET /api/jeton/diamond-sales). */
export type DiamondSaleIn = {
  id: number;
  from: JetonPerson | null;
  bank: JetonPerson;
  diamonds: number;
  valueTl: number | null;
  /** An agency's earnings sent to me: only staff can give it back. */
  agency: boolean;
  createdAt: string;
  returned: { id: number; at: string; byBank: boolean; reason: string | null } | null;
  /** Whether I may give it back now; `why` says why not. */
  returnable: boolean;
  why: string | null;
  /** Ödendi (Dec 2026): when I (or staff) marked that I paid the seller outside the app; an older server: undefined. */
  paidAt?: string | null;
  paidBy?: { name: string | null; publicNo: string | null; byBank: boolean } | null;
  paidNote?: string | null;
  /** Whether it may be marked paid now (not paid, not given back). */
  payable?: boolean;
};
/** My Coins Bank's incoming diamond sales; `returnDays`: how long I may give one back myself. */
export const jetonDiamondSales = () => call<{ sales: DiamondSaleIn[]; returnDays: number }>('GET', '/api/jeton/diamond-sales');
/** İade et / Reddet: a diamond sale given back in full (the diamonds go back to the seller); once. */
export const jetonReturnSale = (transfer: number, reason: string) =>
  call<{ transfer: number; sale: number; diamonds: number; valueTl: number | null }>('POST', '/api/jeton/diamond-sales/return', { transfer, reason });
/** Ödendi: I paid the seller of this diamond sale outside the app; once, and it can't be given back after. */
export const jetonSalePaid = (transfer: number, note?: string) =>
  call<{ sale: number; paidAt: string }>('POST', '/api/jeton/diamond-sales/paid', { transfer, ...(note ? { note } : {}) });
/** A Coins Bank's buyers: who wrote to it lately (blocks either way left out). */
/** `lastAt`: when they last wrote (an older server: none). */
export type JetonBuyer = UserCard & { lastAt?: string | null };
export const jetonBuyers = () => call<{ buyers: JetonBuyer[] }>('GET', '/api/jeton/buyers').then((r) => r.buyers);
/** Coins Bank ödeme bilgileri (server/api/coins-bank-pay.mjs): my WhatsApp number and IBANs (lib/pay-info parses them). */
export const coinsBankPay = () => call<unknown>('GET', '/api/coins-bank/pay');
export type PayInfoInput = { whatsapp: string; ibans: { id?: string; holder: string; iban: string; bank: string; note: string }[] };
export const saveCoinsBankPay = (b: PayInfoInput) => call<unknown>('POST', '/api/coins-bank/pay', b);
/** Sends my WhatsApp number or one IBAN to `to` as a card (a copy of it as it is now). */
export const sendPayCard = (to: string, kind: 'whatsapp' | 'iban', iban?: string, ref = newRef()) =>
  call<{ message: DirectMessage; replay: boolean }>('POST', '/api/coins-bank/send', { to, kind, ...(iban ? { iban } : {}), ref });
/** A Coins Bank sends coins from its stock to someone who paid it outside the app (paymentRef: the receipt). */
export const jetonTransfer = (to: string, coins: number, paymentRef: string, note: string, ref = newRef()) =>
  call<{ user: ServerUser; replay: boolean; transfer: JetonTransfer }>('POST', '/api/jeton/transfer', { to, coins, paymentRef, note, ref });
/** Where my coins came from (server/api/wallet.mjs): a Coins Bank's stock by source. */
export const walletCoins = () => call<{ coins: number; channels: { channel: string; label: string; remaining: number }[] }>('GET', '/api/wallet/coins');
/**
 * Odalar arası PK (server/api/pk-cross.mjs): `red` is the inviting room, `blue` the invited one; `score` each room's
 * points from its own gifts. 'invite' waits for the blue room's answer until `inviteExpiresAt`; 'active' covers the
 * countdown (before `startAt`). `reason`: why it ended early ('staff': a room's staff ended or withdrew it).
 * `pairs` leaves out people I have blocked or who blocked me (the scores still count them).
 */
export type ServerCrossPk = {
  id: string;
  status: 'invite' | 'active' | 'done' | 'cancelled' | 'declined' | 'expired';
  reason: 'staff' | 'room_closed' | null;
  endedRoom: string | null;
  durationMin: number;
  createdAt: string;
  inviteExpiresAt: string;
  startAt: string | null;
  endAt: string | null;
  red: { room: ServerRoom | null; score: number };
  blue: { room: ServerRoom | null; score: number };
  pairs: { from: string; to: string; side: 'red' | 'blue'; points: number; gifts: number }[];
  people: UserCard[];
};
export type ServerCrossPkAnswer = { cross: ServerCrossPk | null; now: string };
/** GET /api/rooms/pk also carries the room's cross-room PK (an older server sends no `cross`). */
export type ServerPkRead = ServerPkAnswer & { cross?: ServerCrossPk | null };
/** Rooms my room may invite now (`q`: a room's 8-digit ID or part of its name). Room staff only. */
export const crossPkRooms = (room: string, q = '') =>
  call<{ rooms: ServerRoom[] }>('GET', `/api/rooms/pk/cross/rooms?room=${encodeURIComponent(room)}${q ? `&q=${encodeURIComponent(q)}` : ''}`).then((r) => r.rooms);
export const inviteCrossPk = (body: { room: string; to: string; durationMin: number; ref: string }) => call<ServerCrossPkAnswer>('POST', '/api/rooms/pk/cross', body);
export const answerCrossPk = (room: string, id: string, accept: boolean) => call<ServerCrossPkAnswer>('POST', '/api/rooms/pk/cross/answer', { room, id, accept });
/** Either room's staff: withdraws or declines an invite, or ends a running PK early (no winner). */
export const endCrossPk = (room: string) => call<ServerCrossPkAnswer>('POST', '/api/rooms/pk/cross/end', { room });

/**
 * Oda Sahibi Merkezi (server/api/room-owner.mjs), the room's owner only. `session`: counted since I came into the
 * room this time (`minutes` ago); false: the last 24 hours (`minutes` null). Visitors and gifts leave my own out.
 * `hours`: different people in the room in each of the last 10 hours, the current one last.
 */
export type ServerOwnerStats = {
  session: boolean;
  since: string;
  minutes: number | null;
  listeners: number;
  peak: number;
  visitors: number;
  visits: number;
  avgStayMin: number;
  newMembers: number;
  gifts: { coins: number; count: number; senders: number };
  level: number;
  xp: number;
  levelXp: number;
  nextXp: number | null;
  hours: { at: string; people: number }[];
};
export const roomOwnerStats = (room: string) => call<ServerOwnerStats>('GET', `/api/rooms/owner-stats?room=${encodeURIComponent(room)}`);
/**
 * Oda katkı sıralaması (server/api/room-contrib.mjs): Cömertlik (`sent`) or Yankı (`received`) in a server room this
 * hour, day or week on Turkey's clock, 1 coin = 1 point. The top 50, my own place (rank null: not on the list) and
 * when the period began.
 */
export type RoomContribBody = { rows: RankingRow[]; me: { rank: number | null; score: number }; since: string };
export const roomContrib = (room: string, side: 'sent' | 'received', period: 'hour' | 'day' | 'week') =>
  call<RoomContribBody>('GET', `/api/rooms/contrib?room=${encodeURIComponent(room)}&side=${side}&period=${period}`);
/** Oda roketi (server/api/room-rocket.mjs): the room's rocket today, read with lib/room-rocket-core parseRocket. */
export const roomRocket = (room: string) => call<unknown>('GET', `/api/rooms/rocket?room=${encodeURIComponent(room)}`);
// Yeni üye ödülleri (server/api/referrals.mjs): the welcome coins I got at sign-up (0: none), the packs whose
// first-purchase gift is still mine, and Arkadaşını Getir: my code, the code I entered, what my invites brought.
export type ServerRewards = {
  welcome: { coins: number; on: boolean; amount: number };
  firstBonus: { on: boolean; packs: { productId: string; bonus: number }[] };
  invite: { on: boolean; coins: number; canEnter: boolean };
};
export const myRewards = () => call<ServerRewards>('GET', '/api/rewards');
/** pending: waiting for the friend's first room; refused: no reward (device: their phone had another account). */
export type InviteStatus = 'pending' | 'paid' | 'refused' | 'revoked';
export type MyInvite = { by: { id: string; name: string } | null; status: InviteStatus | null; reason: 'device' | 'blocked' | 'staff' | null; coins: number; canEnter: boolean; enterUntil: string };
export type InviteStats = { invited: number; rewarded: number; waiting: number; earned: number };
export type ServerInvite = { code: string; on: boolean; coins: number; dailyCap: number; enterDays: number; stats: InviteStats; mine: MyInvite };
export const myInvite = () => call<ServerInvite>('GET', '/api/invite');
/** 404 unknown code; 409 with data.code already | invite_off | too_late | newer | device. */
export const redeemInvite = (code: string) => call<{ mine: MyInvite }>('POST', '/api/invite/redeem', { code }).then((r) => r.mine);
// API oyunları (server/api/game-providers.mjs), only while the server has them on (GET /api/config `games`): the
// games providers play by API, read with lib/api-games-core.
export const apiGames = () => call<unknown>('GET', '/api/games');
/** Oyun merkezi's winners line: the game wins of the last 24 hours that were announced (GET /api/games/wins). */
export const apiGameWins = () => call<unknown>('GET', '/api/games/wins');
/** A session for one game: the address its web view opens (POST /api/games/launch). 409 off or closed, 403 locked. */
export const apiGameLaunch = (game: string) => call<unknown>('POST', '/api/games/launch', { game });
/** Sıralama › Oda XP (server/api/room-xp.mjs): open rooms by the room XP their gifts earned in the period. */
export type RoomXpRow = { rank: number; room: ServerRoom; score: number };
export const roomXpRankings = (period: 'day' | 'week' | 'month') => call<{ rows: RoomXpRow[] }>('GET', `/api/rankings/room-xp?period=${period}`).then((r) => r.rows);

// --- Sanctions (server/api/sanctions.mjs). With an appeal session (after a ban) only these two work.
export type MyAppeal = { id: number; sanctionId: number; status: 'open' | 'needs_review' | 'upheld' | 'reduced' | 'lifted'; note: string | null; createdAt: string; decidedAt: string | null };
/** `as`: the appeal session a ban refusal gave (the normal session otherwise). */
async function withSession<T>(as: string | null | undefined, run: () => Promise<T>) {
  if (!as) return run();
  // Read the saved session first: it must not land on top of the appeal session while this runs.
  await restoreSession();
  const saved = session;
  session = as;
  try {
    return await run();
  } finally {
    if (session === as) session = saved;
  }
}
export const mySanctions = (as?: string | null) => withSession(as, () => call<{ serverNow: string; sanctions: SanctionView[]; appeals: MyAppeal[] }>('GET', '/api/sanctions/mine', undefined, !!as));
export const appealSanction = (sanction: number, text: string, as?: string | null) =>
  withSession(as, () => call<{ appeal: MyAppeal }>('POST', '/api/sanctions/appeal', { sanction, text }, !!as).then((r) => r.appeal));
/** Room staff: mute someone in this room (text = chat, voice = mic); `minutes` null = until lifted (owner only). */
export const roomMute = (room: string, user: string, kind: 'text' | 'voice', minutes: number | null, reason?: string) =>
  call<{ sanction: SanctionView }>('POST', '/api/rooms/mute', { room, user, kind, minutes, ...(reason ? { reason } : {}) });
export const roomUnmute = (sanction: number) => call<{ lifted: boolean }>('POST', '/api/rooms/unmute', { sanction });
export const roomMutes = (room: string) => call<{ mutes: (SanctionView & { userId: string; userName: string; userAvatar?: string | null })[] }>('GET', `/api/rooms/mutes?room=${encodeURIComponent(room)}`).then((r) => r.mutes);

// --- Canlı ayarlar (server/api/live-settings.mjs): admin role only (403 otherwise). Every save sends the reason,
// the version it was based on (baseV) and this app's version; a stale baseV answers 409 stale, a big change
// without confirm 409 confirm_needed (ApiError.data.v / .preview).
export type LiveKey =
  | 'features_off'
  | 'notice'
  | 'min_version'
  | 'gifts_hidden'
  | 'shop_hidden'
  | 'packs_hidden'
  | 'campaign'
  | 'exchange_usd_try'
  | 'withdraw_max_diamonds'
  | 'withdraw_weekly_diamonds'
  | 'otp_global_per_hour'
  | 'backpack_call_task'
  | OneOnOneKey
  | RewardKey
  | DecorKey
  | RoomKey
  | EventKey;
/** Odalar (server/api/live-registry.mjs, "Odalar"): when a room without its staff closes, and the Patron koltuğu's coins and minutes. */
export type RoomKey = 'room_open_min_wealth' | 'room_staff_away_minutes' | 'room_empty_close_on' | 'room_empty_minutes' | 'room_admin_open' | 'boss_seat_coins' | 'room_owner_bonus_pct' | 'boss_seat_minutes' | 'dj_live_kbps' | 'room_video_on' | 'dj_live_per_room' | 'phone_sound_on';
/** Etkinlik Merkezi (server/api/live-registry.mjs, "Etkinlikler"): who may apply, how far ahead, how long and big, the grace, strikes. */
export type EventKey =
  | 'event_min_room_level'
  | 'event_min_lead_minutes'
  | 'event_max_minutes'
  | 'event_max_capacity'
  | 'event_grace_minutes'
  | 'event_strike_limit'
  | 'event_block_days'
  | 'event_reminders_off';
/** Oda süslemesi (server/api/live-registry.mjs, "Oda süslemesi"): which sales are off, Özel süsleme's price and days. */
export type DecorKey = 'room_decor_off' | 'room_bg_custom_price' | 'room_bg_custom_days';
/** Yeni üye ödülleri (server/api/live-registry.mjs): which rewards are off, and their amounts and daily cap. */
export type RewardKey = 'rewards_off' | 'welcome_coins' | 'invite_coins' | 'invite_daily_cap';
/** 1v1 and Eşleşme (server/api/live-registry.mjs, "Birebir ve eşleşme"): whole numbers. */
export type OneOnOneKey =
  | 'dm_price'
  | 'dm_photo_price'
  | 'dm_voice_on'
  | 'dm_voice_scan_on'
  | 'dm_voice_seconds'
  | 'call_voice_price'
  | 'call_video_price'
  | 'call_free'
  | 'call_free_seconds'
  | 'call_plain_voice_price'
  | 'call_plain_video_price'
  | 'match_voice_price'
  | 'match_video_price'
  | 'call_charge_after_seconds'
  | 'call_earn_after_seconds'
  | 'greet_daily_women'
  | 'featured_msg_points'
  | 'featured_voice_points'
  | 'featured_video_points'
  | 'featured_gift_coins'
  | 'match_free'
  | 'match_free_seconds'
  | 'heart_voice_level'
  | 'heart_video_level'
  | 'heart_msg_points'
  | 'heart_msg_daily'
  | 'heart_grace_days'
  | 'heart_half_days';
/** A setting's value: a list of ids, text, a number, a campaign, or null for the built-in default. */
export type LiveValue = string | number | string[] | CatalogCampaign | null;
export type LiveSetting = {
  key: LiveKey;
  group: string;
  label: string;
  help: string;
  type: string;
  bounds: Record<string, unknown>;
  default: LiveValue;
  /** The stored value (null: the default). */
  value: LiveValue;
  /** What applies now (the stored value, else the default and .env). */
  effective: LiveValue;
  /** The stored value no longer passes the server's rules: the default is used. */
  invalid: boolean;
  changedAt: string | null;
  changedBy: { id: string; name: string } | null;
  reason: string | null;
};
export type LiveSettingsView = {
  v: number;
  /** LIVE_SAFE_MODE=1 on the server: the table is ignored and nothing can be saved. */
  safeMode: boolean;
  env: { featuresOff: string[]; notice: string | null; minVersion: string | null };
  settings: LiveSetting[];
};
export type LivePreviewLine = { key: LiveKey; label: string; before: LiveValue; after: LiveValue; impact: string; big: boolean };
export type LivePreview = { preview: LivePreviewLine[]; needsConfirm: boolean };
export type LiveSaved = { batch: string; v: number; preview: LivePreviewLine[] };
type LiveWrite = { reason: string; baseV: number; confirm?: boolean; appVersion?: string };
export type LiveSaveBody = LiveWrite & { changes: Partial<Record<LiveKey, LiveValue>> };
export type LiveRollbackBody = LiveWrite & { batch: string };
export type LiveBatch = {
  /** Paging cursor for liveHistory(before) when the server sends it. */
  id?: number;
  batch: string;
  at: string;
  by: { id: string; name: string };
  reason: string;
  rollbackOf: string | null;
  changes: { key: LiveKey; label: string; before: LiveValue; after: LiveValue }[];
};

export const liveSettings = () => call<LiveSettingsView>('GET', '/api/admin/live-settings');
/** `dryRun: true` previews (nothing saved); without it the change is saved and every admin is told. */
export function setLiveSettings(body: LiveSaveBody & { dryRun: true }): Promise<LivePreview>;
export function setLiveSettings(body: LiveSaveBody & { dryRun?: false }): Promise<LiveSaved>;
export function setLiveSettings(body: LiveSaveBody & { dryRun?: boolean }) {
  return call<LivePreview | LiveSaved>('POST', '/api/admin/live-settings', body);
}
/** The newest saves first (at most 100); `before` pages back (an id from the server's order). */
export const liveHistory = (before?: number, limit = 30) =>
  call<{ batches: LiveBatch[] }>('GET', `/api/admin/live-settings/history?limit=${limit}${before === undefined ? '' : `&before=${before}`}`);
/** Undoes one save: each of its keys goes back to the value before it. `dryRun: true` previews. */
export function rollbackLive(body: LiveRollbackBody & { dryRun: true }): Promise<LivePreview>;
export function rollbackLive(body: LiveRollbackBody & { dryRun?: false }): Promise<LiveSaved>;
export function rollbackLive(body: LiveRollbackBody & { dryRun?: boolean }) {
  return call<LivePreview | LiveSaved>('POST', '/api/admin/live-settings/rollback', body);
}

// --- Koruma (server/api/guards.mjs) ------------------------------------------------------------------------------
// Read with lib/guard-core's parsers: the answers are taken as unknown.
export const guardArea = (user: string) => call<unknown>('GET', `/api/guard?user=${encodeURIComponent(user)}`);
export const guardMine = () => call<unknown>('GET', '/api/guard/me');
export const guardEnd = (ward: string) => call<{ ended: boolean }>('POST', '/api/guard/end', { ward });
export const guardSettings = (body: { off?: boolean; threshold?: number }) => call<{ settings: unknown }>('POST', '/api/guard/settings', body);
