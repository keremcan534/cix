// Push notifications. A phone registers its token after sign-in; sending never blocks or fails the request
// that caused it. Two kinds of token:
//   expo  an Expo push token, sent through Expo's push service (older builds)
//   apns  an iPhone's own APNs device token, sent straight to Apple (HTTP/2, token auth with the team's .p8 key)
//   fcm   the phone's own Firebase token (app lib/push), sent straight through Firebase Cloud Messaging (HTTP v1)
//         with the project's service account key. A call rings on the phone's "calls" channel (highest
//         importance, ringtone), everything else on "default".
//
//   POST /api/push/register   { token, platform, kind?, lang? }   → { registered }   lang: 'en' | 'az', the language its pushes come in
//   POST /api/push/unregister { token }                    → { registered: false }
//
// PUSH_URL overrides Expo's address (tests); EXPO_ACCESS_TOKEN is sent when push security is turned on in the
// Expo project. FCM_SERVICE_ACCOUNT_B64: the Firebase service account key (its JSON, base64; server.yml writes
// it from the FCM_SERVICE_ACCOUNT secret). Without it Firebase tokens are kept but nothing is sent to them.
// FCM_URL overrides Firebase's address (tests). PUSH_ENABLED=0 turns sending off.
import crypto from 'node:crypto';
import http2 from 'node:http2';

import { HttpError, auth, db, env, readJson } from './core.mjs';
import { cleanLang, pushIn } from './i18n.mjs';
import { line } from './live-line.mjs';
import { pushMuteSql } from './notify-prefs.mjs';

const URL = env.PUSH_URL ?? 'https://exp.host/--/api/v2/push/send';
const ENABLED = env.PUSH_ENABLED !== '0';
const TOKEN = /^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]{10,100}\]$/;
const FCM_TOKEN = /^[A-Za-z0-9_:-]{20,1024}$/;
const APNS_TOKEN = /^[0-9a-fA-F]{64,200}$/;
const PLATFORMS = ['ios', 'android', 'web'];
const KINDS = { expo: TOKEN, fcm: FCM_TOKEN, apns: APNS_TOKEN };

/** The Firebase service account (project_id, client_email, private_key, token_uri), or null when not set. */
const ACCOUNT = (() => {
  const raw = String(env.FCM_SERVICE_ACCOUNT_B64 ?? '').trim();
  if (!raw) return null;
  try {
    const a = JSON.parse(Buffer.from(raw, 'base64').toString('utf8'));
    if (typeof a.project_id === 'string' && typeof a.client_email === 'string' && typeof a.private_key === 'string') return a;
  } catch {
    // Reported below without the value.
  }
  console.error('FCM_SERVICE_ACCOUNT_B64 is not a Firebase service account key: Firebase push is off');
  return null;
})();
export const fcmOn = () => !!ACCOUNT;
const FCM_BASE = env.FCM_URL ?? 'https://fcm.googleapis.com';

let access = null;
let asking = null;
/**
 * An OAuth access token for Firebase messaging from the service account (a signed JWT), reused until near its end.
 * Phones sent to at once wait for the same request rather than each asking Google.
 */
function accessToken() {
  if (access && access.until > Date.now() + 60_000) return Promise.resolve(access.token);
  asking ??= newAccessToken().finally(() => {
    asking = null;
  });
  return asking;
}
async function newAccessToken() {
  const tokenUri = typeof ACCOUNT.token_uri === 'string' && ACCOUNT.token_uri ? ACCOUNT.token_uri : 'https://oauth2.googleapis.com/token';
  const now = Math.floor(Date.now() / 1000);
  const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({ iss: ACCOUNT.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: tokenUri, iat: now, exp: now + 3600 })}`;
  const signature = crypto.createSign('RSA-SHA256').update(unsigned).sign(ACCOUNT.private_key, 'base64url');
  const res = await fetch(tokenUri, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${signature}` }),
    signal: AbortSignal.timeout(10_000),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || typeof j.access_token !== 'string') throw new Error(`firebase auth ${res.status}`);
  access = { token: j.access_token, until: Date.now() + Number(j.expires_in ?? 3600) * 1000 };
  return access.token;
}

/**
 * Apple's key for push (token-based auth): APNS_KEY_B64 (the .p8 file, base64), APNS_KEY_ID, APNS_TEAM_ID; APNS_TOPIC
 * is the app's bundle id. Null (Apple push off) when any is missing.
 */
const APNS = (() => {
  const raw = String(env.APNS_KEY_B64 ?? '').trim();
  if (!raw || !env.APNS_KEY_ID || !env.APNS_TEAM_ID) return null;
  try {
    const key = crypto.createPrivateKey(Buffer.from(raw, 'base64').toString('utf8'));
    return { key, keyId: String(env.APNS_KEY_ID), team: String(env.APNS_TEAM_ID), topic: String(env.APNS_TOPIC || 'com.similarclub.app') };
  } catch {
    console.error('APNS_KEY_B64 is not an Apple .p8 key: Apple push is off');
    return null;
  }
})();
export const apnsOn = () => !!APNS;
// Store and TestFlight builds use Apple's production address; APNS_SANDBOX=1 for builds signed for development.
const APNS_URL = env.APNS_URL ?? (env.APNS_SANDBOX === '1' ? 'https://api.sandbox.push.apple.com' : 'https://api.push.apple.com');

let apnsJwt = null;
/** Apple's bearer token (ES256, the key id and team), made again every 50 minutes (Apple wants 20–60). */
function apnsBearer() {
  const now = Math.floor(Date.now() / 1000);
  if (apnsJwt && apnsJwt.at > now - 50 * 60) return apnsJwt.token;
  const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = `${part({ alg: 'ES256', kid: APNS.keyId })}.${part({ iss: APNS.team, iat: now })}`;
  const sig = crypto.sign('sha256', Buffer.from(unsigned), { key: APNS.key, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  apnsJwt = { token: `${unsigned}.${sig}`, at: now };
  return apnsJwt.token;
}

/**
 * Apple's payload for one notification. The app's data travels under `body`, where expo-notifications reads a remote
 * notification's data on iPhone (lib/push-target sees the same keys as from Expo). A ringing call is time-sensitive,
 * so a Focus mode lets it through, and is worth showing only while it can still be answered.
 */
export function apnsMessage({ title, body, data = {} }) {
  const ringing = data.type === 'call' && !data.missed;
  return {
    payload: { aps: { alert: { title, body: short(body) }, sound: coinSound(data) ? COIN_SOUND_FILE : 'default', ...(ringing ? { 'interruption-level': 'time-sensitive' } : {}) }, body: data },
    expiration: Math.floor(Date.now() / 1000) + (ringing ? 45 : 86400),
    collapse: ringing ? `call-${data.call}` : null,
  };
}

/**
 * Sends to Apple device tokens over one HTTP/2 connection; tokens Apple reports as gone (410, or 400 BadDeviceToken)
 * are deleted. A failed phone is counted (one log line) and the others still get theirs.
 */
async function sendApns(tokens, n) {
  const m = apnsMessage(n);
  const body = JSON.stringify(m.payload);
  const gone = [];
  const failed = {};
  const client = http2.connect(APNS_URL);
  client.on('error', () => {});
  const one = (token) =>
    new Promise((resolve) => {
      const headers = {
        ':method': 'POST',
        ':path': `/3/device/${token}`,
        authorization: `bearer ${apnsBearer()}`,
        'apns-topic': APNS.topic,
        'apns-push-type': 'alert',
        'apns-priority': '10',
        'apns-expiration': String(m.expiration),
        'content-type': 'application/json',
        ...(m.collapse ? { 'apns-collapse-id': m.collapse } : {}),
      };
      let status = 0;
      let text = '';
      const req = client.request(headers);
      req.setTimeout(10_000, () => req.close(http2.constants.NGHTTP2_CANCEL));
      req.on('response', (h) => (status = Number(h[':status'])));
      req.on('data', (c) => (text += c));
      req.on('error', () => resolve('network'));
      req.on('close', () => {
        if (status === 200) return resolve(null);
        let reason = '';
        try {
          reason = JSON.parse(text).reason ?? '';
        } catch {
          // No answer body.
        }
        if (status === 410 || reason === 'BadDeviceToken' || reason === 'Unregistered') {
          gone.push(token);
          return resolve(null);
        }
        if (status === 403) apnsJwt = null;
        resolve(status ? `${status}${reason ? ` ${reason}` : ''}` : 'timeout');
      });
      req.end(body);
    });
  try {
    for (let i = 0; i < tokens.length; i += FCM_PARALLEL) {
      const why = await Promise.all(tokens.slice(i, i + FCM_PARALLEL).map(one));
      for (const w of why) if (w) failed[w] = (failed[w] ?? 0) + 1;
    }
  } finally {
    client.close();
  }
  if (gone.length) await db.query('DELETE FROM push_tokens WHERE token = ANY($1::text[])', [gone]);
  if (Object.keys(failed).length) console.error('apple push failed', JSON.stringify(failed), `of ${tokens.length}`);
}

const short = (body) => (body.length > 140 ? `${body.slice(0, 139)}…` : body);

// Firebase refuses a message whose data uses a reserved key: the sender travels as `sender` (app lib/push-target).
const FCM_DATA_KEY = { from: 'sender' };

/**
 * Coin top-ups (topup-notice.mjs, and a Coins Bank's sale) ring with the cash sound: on Android their own channel
 * "coins" (the app makes it with the sound, lib/push; an older app without it shows them on its default channel), on
 * an iPhone the sound file in the app (app.json expo-notifications sounds).
 */
const COIN_SOUND = new Set(['topup', 'coins_bank']);
export const COIN_SOUND_FILE = 'kasa.wav';
export const coinSound = (data) => data?.type === 'team' && COIN_SOUND.has(data.category);

/** The Firebase message for one phone: a ringing call on the "calls" channel, a top-up on "coins", the rest on "default". */
export function fcmMessage(token, { title, body, data = {} }) {
  const ringing = data.type === 'call' && !data.missed;
  const coins = coinSound(data);
  return {
    message: {
      token,
      notification: { title, body: short(body) },
      // Firebase's data values are strings.
      data: Object.fromEntries(Object.entries(data).map(([k, v]) => [FCM_DATA_KEY[k] ?? k, String(v)])),
      android: {
        priority: 'HIGH',
        // A call is only worth ringing while it can still be answered.
        ttl: ringing ? '45s' : '86400s',
        notification: { channel_id: ringing ? 'calls' : coins ? 'coins' : 'default', sound: coins ? 'kasa' : 'default', ...(ringing ? { tag: `call-${data.call}` } : {}) },
      },
      apns: { payload: { aps: { sound: coins ? COIN_SOUND_FILE : 'default' } } },
    },
  };
}

/**
 * POSTs JSON and reads the answer ({} when it isn't JSON). A connection lost before the answer (reset, refused) is
 * tried once more; a timeout is not, as the service may already have the message. Throws when the send failed.
 */
async function post(url, headers, body) {
  for (let tries = 1; ; tries++) {
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body, signal: AbortSignal.timeout(10_000) });
      return { res, j: await res.json().catch(() => ({})) };
    } catch (e) {
      if (tries >= 2 || e?.name === 'TimeoutError') throw e;
    }
  }
}
const failure = (e) => (e?.name === 'TimeoutError' ? 'timeout' : 'network');

// Firebase takes one phone per request: this many go at once, so a room's 5,000 followers hear of it in seconds
// rather than one request after another.
const FCM_PARALLEL = 16;
// A lost connection or a timeout is about the way to Firebase, not the phone. This many phones in a row without an
// answer means Firebase is out of reach: the send stops (in about 20 s if every request hangs) rather than wait out
// each of 5,000 followers, 10 s each with FCM_PARALLEL sockets held. Any answer from Firebase starts the count
// again, so a connection lost now and then stops nothing.
const FCM_DOWN_AFTER = 2 * FCM_PARALLEL;

/**
 * Sends to Firebase tokens, FCM_PARALLEL at a time; tokens Firebase no longer knows are deleted. A phone whose
 * request fails is counted (one log line at the end) and the others still get theirs, unless Firebase is out of
 * reach (FCM_DOWN_AFTER): then the phones not yet tried are counted as `not_tried` and left.
 */
async function sendFcm(tokens, n) {
  const url = `${FCM_BASE}/v1/projects/${encodeURIComponent(ACCOUNT.project_id)}/messages:send`;
  const gone = [];
  const failed = {};
  let next = 0;
  let noAccess = null;
  let unanswered = 0;
  let down = false;
  const sender = async () => {
    while (next < tokens.length && !noAccess && !down) {
      const token = tokens[next++];
      let bearer;
      try {
        bearer = await accessToken();
      } catch (e) {
        // No phone can be reached without it: stop instead of asking Google again for each one.
        noAccess = e;
        return;
      }
      let why;
      try {
        const { res, j } = await post(url, { authorization: `Bearer ${bearer}` }, JSON.stringify(fcmMessage(token, n)));
        unanswered = 0;
        if (res.ok) continue;
        const codes = (j.error?.details ?? []).map((d) => d?.errorCode);
        // INVALID_ARGUMENT can be about the message rather than the phone, so it never deletes a token.
        if (res.status === 404 || codes.includes('UNREGISTERED')) {
          gone.push(token);
          continue;
        }
        if (res.status === 401) access = null;
        why = res.status;
      } catch (e) {
        why = failure(e);
        if (++unanswered >= FCM_DOWN_AFTER) down = true;
      }
      failed[why] = (failed[why] ?? 0) + 1;
    }
  };
  await Promise.all(Array.from({ length: Math.min(FCM_PARALLEL, tokens.length) }, sender));
  if (down) failed.not_tried = tokens.length - next;
  if (gone.length) await db.query('DELETE FROM push_tokens WHERE token = ANY($1::text[])', [gone]);
  if (Object.keys(failed).length) console.error('firebase push failed', JSON.stringify(failed), `of ${tokens.length}`);
  if (noAccess) throw noAccess;
}

/** Sends to Expo tokens in batches of 100; tokens Expo reports as unregistered are deleted. A failed batch doesn't stop the next. */
async function sendExpo(tokens, { title, body, data }) {
  for (let i = 0; i < tokens.length; i += 100) {
    const batch = tokens.slice(i, i + 100);
    let j;
    try {
      ({ j } = await post(
        URL,
        { accept: 'application/json', ...(env.EXPO_ACCESS_TOKEN ? { authorization: `Bearer ${env.EXPO_ACCESS_TOKEN}` } : {}) },
        JSON.stringify(batch.map((to) => ({ to, title, body: short(body), data, priority: 'high', ...(coinSound(data) ? { sound: COIN_SOUND_FILE, channelId: 'coins' } : { sound: 'default' }) }))),
      ));
    } catch (e) {
      console.error('expo push failed', failure(e), `${batch.length} of ${tokens.length}`);
      continue;
    }
    const gone = (j.data ?? []).map((t, k) => (t.status === 'error' && t.details?.error === 'DeviceNotRegistered' ? batch[k] : null)).filter(Boolean);
    if (gone.length) await db.query('DELETE FROM push_tokens WHERE token = ANY($1::text[])', [gone]);
  }
}

/**
 * Sends one notification to every phone of `userIds`. `data` reaches the app (e.g. { type: 'message', from })
 * so a tap can open the right screen. `kind` (default data.type) picks the person's Bildirimler choice that applies
 * (notify-prefs.mjs PUSH_CATEGORY): a muted or snoozed category sends no push, the live line still tells the app.
 */
export function notify(userIds, { title, body, data = {}, kind = data.type }) {
  // The open app hears of it at once on its live line (only the type and ids), whether or not pushes are on.
  line(userIds, data.type ?? 'note', data);
  if (!ENABLED || !userIds.length) return;
  (async () => {
    // Only phones whose session still exists (a revoked or signed-out one gets nothing); older rows have none.
    const muted = pushMuteSql(kind, 'p.user_id');
    // A security notice (docs/SIFRE.md) also reaches the phones a newer sign-in closed in the last day: when it was a
    // stranger's, the owner's phone is one of them, and the only one that should hear of it.
    const closed = data.category === 'security' ? "OR s.replaced_at > now() - interval '1 day'" : '';
    const r = await db.query(
      `SELECT p.token, p.kind, p.lang FROM push_tokens p
        WHERE p.user_id = ANY($1::uuid[]) AND (p.session_hash IS NULL OR EXISTS (SELECT 1 FROM sessions s WHERE s.token_hash = p.session_hash AND (s.replaced_at IS NULL ${closed})))
          ${muted ? `AND NOT ${muted}` : ''}`,
      [userIds],
    );
    // Each phone in its own language (push_tokens.lang; older apps name none: Turkish).
    const langs = [...new Set(r.rows.map((x) => cleanLang(x.lang)))];
    await Promise.all(
      langs.flatMap((lang) => {
        const of = (kind) => r.rows.filter((x) => x.kind === kind && cleanLang(x.lang) === lang).map((x) => x.token);
        const n = lang === 'tr' ? { title, body, data } : pushIn({ title, body, data }, lang);
        return [
          of('expo').length ? sendExpo(of('expo'), n) : null,
          ACCOUNT && of('fcm').length ? sendFcm(of('fcm'), n) : null,
          APNS && of('apns').length ? sendApns(of('apns'), n) : null,
        ];
      }),
    );
  })().catch((e) => console.error('push failed', String(e).slice(0, 200)));
}

export const pushRoutes = {
  async 'POST /api/push/register'(req) {
    const u = await auth(req);
    const { token, platform, kind = 'expo', lang } = await readJson(req);
    if (!Object.hasOwn(KINDS, kind)) throw new HttpError(400, 'Geçersiz bildirim anahtarı');
    if (typeof token !== 'string' || !KINDS[kind].test(token)) throw new HttpError(400, 'Geçersiz bildirim anahtarı');
    if (!PLATFORMS.includes(platform)) throw new HttpError(400, 'Geçersiz platform');
    // A phone that signs in to another account moves its token there, and to the session it signed in with.
    await db.query(
      `INSERT INTO push_tokens (token, user_id, platform, kind, session_hash, lang) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (token) DO UPDATE SET user_id = EXCLUDED.user_id, platform = EXCLUDED.platform, kind = EXCLUDED.kind, session_hash = EXCLUDED.session_hash, lang = EXCLUDED.lang, updated_at = now()`,
      [token, u.id, platform, kind, u.session_hash ?? null, cleanLang(lang)],
    );
    return { registered: true };
  },

  async 'POST /api/push/unregister'(req) {
    const u = await auth(req);
    const { token } = await readJson(req);
    if (typeof token !== 'string') throw new HttpError(400, 'Geçersiz bildirim anahtarı');
    await db.query('DELETE FROM push_tokens WHERE token = $1 AND user_id = $2', [token, u.id]);
    return { registered: false };
  },
};
