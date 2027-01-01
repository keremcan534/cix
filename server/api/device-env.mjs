// Emülatör engeli (owners, 21 Dec 2026: "uygulamaya emülatör ile giriş yapılamasın"; docs/EMULATOR.md).
//
// Two checks at every sign-in (auth.mjs) and at the app's start (POST /api/devices/register, sanctions.mjs):
//
// 1. The device's own report (Canlı ayarlar › Cihaz güvenliği › emulator_block_on, default on). An app since 1.2.8
//    sends `deviceInfo.emu`, the emulator signs it sees (app/modules/similar-device-check, lib/device-check). A
//    STRONG sign (one a real phone never shows) refuses with 403 { code: 'emulator_blocked' }. The weak ones (x86,
//    no motion sensor, expo-device's broad guess) are only written down. An older app sends no `emu` and is never
//    refused here: nobody on an older version is locked out.
// 2. Play Integrity (integrity_on, default off until the owners set it up in Play Console). The app asks Play for a
//    token at sign-in while GET /api/config says `integrity: true` and sends `integrity: { token, step }`; the nonce
//    is the SHA-256 (base64url) of `similarclub-signin:<installId>:<step>`, so a token is bound to this install, and
//    Google's own timestamp must be under 10 minutes old. Refused (403 { code: 'device_unverified' }) only when Google
//    answered and said no: the app is not Play's copy (PLAY_RECOGNIZED), or the device lacks MEETS_DEVICE_INTEGRITY,
//    or the token isn't for this app, install or time. No token (Play gave none: a phone without Google services, a
//    timeout), Google unreachable or no service account: let in, and the device stays 'unverified'.
//    The device row's device_verification_status (migration 014) becomes 'verified' or 'failed'.
//
// Never refused: staff (admin, moderator) and the app IDs in emulator_allow_ids, by the account the sign-in would
// reach; a new account can't be opened on an emulator at all. Every refusal is written to device_env_refusals (one a
// minute per device and reason) and audited; staff read them in GET /api/admin/sanctions/env-refusals.
import crypto from 'node:crypto';

import { HttpError, db, env } from './core.mjs';
import { testIdsOf } from './live-registry.mjs';
import { integrityOn } from './features.mjs';
import { live } from './live-settings.mjs';
// sanctions.mjs imports this module too (the app's start); audit is only called at run time.
import { audit } from './sanctions.mjs';

/** Signs a real phone never shows. Any one of them refuses. */
export const STRONG = Object.freeze(['qemu', 'hardware', 'build', 'files', 'packages', 'pc_games', 'ios_simulator']);
/** Signs that real phones can show too (an Intel phone, a phone without a motion sensor, expo-device's broad guess). */
export const WEAK = Object.freeze(['x86', 'no_sensors', 'not_device']);
const KNOWN = new Set([...STRONG, ...WEAK]);

export const EMULATOR_MESSAGE = 'Similar Club emülatörde kullanılamaz.';
export const UNVERIFIED_MESSAGE = 'Bu cihaz doğrulanamadı. Similar Club’ı Google Play’den indirip değiştirilmemiş bir telefonda kullan.';

/** The signs in `deviceInfo.emu` (known codes, each once, sorted); null when the app sent none (an older app). */
export function signsOf(b) {
  const d = b?.deviceInfo;
  if (!d || typeof d !== 'object' || Array.isArray(d) || !Array.isArray(d.emu)) return null;
  return [...new Set(d.emu.filter((x) => typeof x === 'string' && KNOWN.has(x)))].sort();
}

/** The strong signs among `signs`: non-empty = an emulator. */
export const strongOf = (signs) => (signs ?? []).filter((x) => STRONG.includes(x));

/** May this account sign in on an emulator anyway: staff, or an app ID in Canlı ayarlar › emulator_allow_ids. */
export function exempt(u, s = live()) {
  if (!u) return false;
  if (u.role === 'admin' || u.role === 'moderator') return true;
  return u.public_no !== null && u.public_no !== undefined && (testIdsOf(s.emulatorAllowIds) ?? []).includes(String(u.public_no));
}

// --- Play Integrity --------------------------------------------------------------------------------------------
const PACKAGE = env.GOOGLE_PLAY_PACKAGE ?? 'com.similarclub.app';
/** Google's addresses; an override is for the tests only and honoured just for a local stand-in (like purchases.mjs). */
const local = (v, real) => (/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(v ?? '') ? v : real).replace(/\/$/, '');
const INTEGRITY_API = local(env.PLAY_INTEGRITY_URL, 'https://playintegrity.googleapis.com');
const TOKEN_URL = local(env.GOOGLE_TOKEN_URL, 'https://oauth2.googleapis.com/token');
const MAX_AGE_MS = 10 * 60_000;
const SKEW_MS = 2 * 60_000;
/**
 * The service account for Play Integrity: the Play purchases one (purchases.mjs), so nothing new reaches the server;
 * its Google Cloud project is the one linked in Play Console › Play Integrity API (docs/EMULATOR.md).
 */
const accountJson = () => env.GOOGLE_SERVICE_ACCOUNT || '';

/** The nonce the app asked Play with (app lib/device-check-core nonceSource), base64url without padding. */
export const nonceOf = (installId, step) => crypto.createHash('sha256').update(`similarclub-signin:${installId}:${step}`).digest('base64url');

/**
 * Google's decoded verdict, judged: 'verified', or 'failed' with why. Pure, for the tests.
 * `p` is tokenPayloadExternal; `installId` the raw install id the sign-in carries; `step` what the app sent.
 */
export function judge(p, installId, step, now = Date.now()) {
  const req = p?.requestDetails ?? {};
  if (req.requestPackageName !== PACKAGE) return { status: 'failed', why: 'package' };
  const strip = (v) => String(v ?? '').replace(/=+$/, '');
  if (!installId || !Number.isSafeInteger(step) || strip(req.nonce) !== nonceOf(installId, step)) return { status: 'failed', why: 'nonce' };
  const at = Number(req.timestampMillis);
  if (!Number.isFinite(at) || at < now - MAX_AGE_MS || at > now + SKEW_MS) return { status: 'failed', why: 'stale' };
  if (p?.appIntegrity?.appRecognitionVerdict !== 'PLAY_RECOGNIZED') return { status: 'failed', why: 'app' };
  const device = p?.deviceIntegrity?.deviceRecognitionVerdict;
  if (!Array.isArray(device) || !device.includes('MEETS_DEVICE_INTEGRITY')) return { status: 'failed', why: 'device' };
  return { status: 'verified', why: '' };
}

let googleToken = { value: '', until: 0 };
async function accessToken() {
  if (googleToken.until > Date.now()) return googleToken.value;
  const sa = JSON.parse(accountJson());
  const now = Math.floor(Date.now() / 1000);
  const b64 = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
  const body = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/playintegrity', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 })}`;
  const assertion = `${body}.${crypto.sign('sha256', Buffer.from(body), sa.private_key).toString('base64url')}`;
  const r = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
    signal: AbortSignal.timeout(8_000),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`integrity token ${r.status} ${j.error ?? ''}`);
  googleToken = { value: j.access_token, until: Date.now() + (j.expires_in - 120) * 1000 };
  return googleToken.value;
}

/**
 * The sign-in's Play Integrity field checked with Google: { status: 'verified' | 'failed' | 'skipped', why }.
 * 'skipped' lets the person in: no field, Play gave the phone no token, or Google could not be asked.
 */
export async function checkIntegrity(b) {
  const x = b?.integrity;
  if (!x || typeof x !== 'object') return { status: 'skipped', why: 'none' };
  if (typeof x.token !== 'string' || x.token.length < 20 || x.token.length > 20_000) return { status: 'skipped', why: typeof x.error === 'string' ? `play:${x.error.slice(0, 40)}` : 'none' };
  try {
    return judge(await decodedOf(b), installOf(b), Number(x.step));
  } catch (e) {
    // A token Google can't read (made up, for another app) is a no; Google's own trouble is not the person's.
    if (e.status === 400) return { status: 'failed', why: 'token' };
    console.error('play integrity', e.message);
    return { status: 'skipped', why: e.status ? `google:${e.status}` : 'google' };
  }
}
const installOf = (b) => (typeof b?.deviceInfo?.installId === 'string' ? b.deviceInfo.installId : typeof b?.deviceKey === 'string' ? b.deviceKey : '');

async function google(path, body) {
  const r = await fetch(`${INTEGRITY_API}/v1/${path}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${await accessToken()}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8_000),
  });
  if (!r.ok) throw Object.assign(new Error(`play-integrity ${r.status}`), { status: r.status });
  return r.json().catch(() => ({}));
}
const decoded = new WeakMap();
/** The verdict in this request's token, asked of Google once however many checks read it (device-marks.mjs too). */
export function decodedOf(b) {
  if (!decoded.has(b)) decoded.set(b, google(`${PACKAGE}:decodeIntegrityToken`, { integrity_token: b.integrity.token }).then((j) => j.tokenPayloadExternal));
  return decoded.get(b);
}
/** The verdict is this very install's and new, whatever it says about the phone and the app. */
export const freshFor = (p, b) => !['package', 'nonce', 'stale'].includes(judge(p, installOf(b), Number(b?.integrity?.step)).why);
/** Google's kept mark for the phone behind a checked token (device recall, docs/BANLI_TELEFON.md). */
export const writeRecall = (token, on) => google(`${PACKAGE}/deviceRecall:write`, { integrityToken: token, newValues: { bitFirst: on } });

// --- The gate --------------------------------------------------------------------------------------------------
/** Writes a refusal once a minute per device and reason; never fails the answer. */
export async function noteRefusal(dev, uid, reason, signs, route) {
  await db
    .query(
      `INSERT INTO device_env_refusals (device_id, user_id, reason, signs, route, app_version, platform)
       SELECT $1, $2, $3, $4, $5, $6, $7
        WHERE $1::bigint IS NULL OR NOT EXISTS (SELECT 1 FROM device_env_refusals WHERE device_id = $1 AND reason = $3 AND created_at > now() - interval '1 minute')`,
      [dev?.id ?? null, uid ?? null, reason, String(signs).slice(0, 200), route, dev?.app ? String(dev.app).slice(0, 30) : null, dev?.platform ?? null],
    )
    .catch((e) => console.error('env refusal', e.message));
}

const refusal = (reason) =>
  Object.assign(new HttpError(403, reason === 'emulator' ? EMULATOR_MESSAGE : UNVERIFIED_MESSAGE), { extra: { code: reason === 'emulator' ? 'emulator_blocked' : 'device_unverified' } });

/**
 * The emulator and Play Integrity checks of a sign-in, before any account is made or session given. `existing()`
 * finds the account the sign-in would reach (null for a new one): staff and allowed IDs pass. Throws the refusal.
 * `route`: dev, phone, email, google, apple, password, restore.
 */
export async function envGate(dev, b, existing, route) {
  const s = live();
  const blockOn = Number(s.emulatorBlockOn) === 1;
  const signs = signsOf(b);
  const strong = strongOf(signs);
  let reason = null;
  let detail = '';
  if (blockOn && strong.length) {
    reason = 'emulator';
    detail = (signs ?? []).join(',');
  } else if (integrityOn(s) && b?.integrity) {
    const v = await checkIntegrity(b);
    if (dev && v.status !== 'skipped') await db.query('UPDATE device_registry SET device_verification_status = $2 WHERE id = $1', [dev.id, v.status]).catch(() => {});
    if (v.status === 'failed') {
      reason = 'integrity';
      detail = v.why;
    }
  }
  if (!reason) return;
  const u = await existing();
  if (exempt(u, s)) {
    await audit(db, { actor: u.id, role: u.role, action: 'env_check', target: u.id, device: dev?.id ?? null, result: 'ok', detail: { reason, signs: detail, route, exempt: true } }).catch(() => {});
    return;
  }
  await noteRefusal(dev, u?.id, reason, detail, route);
  await audit(db, { actor: u?.id ?? null, role: 'user', action: 'sign_in', target: u?.id ?? null, device: dev?.id ?? null, result: 'blocked', detail: { reason, signs: detail, route } }).catch(() => {});
  throw refusal(reason);
}

/**
 * The app's start (POST /api/devices/register) on an emulator: the session ends and the person reads why. Only the
 * device's own report counts here (no Play Integrity token at start).
 */
export async function envGateSession(me, dev, b) {
  const s = live();
  if (Number(s.emulatorBlockOn) !== 1) return;
  const signs = signsOf(b);
  if (!strongOf(signs).length || exempt(me, s)) return;
  await db.query('DELETE FROM sessions WHERE token_hash = $1', [me.session_hash]);
  await noteRefusal(dev, me.id, 'emulator', signs.join(','), 'register');
  await audit(db, { actor: me.id, role: 'user', action: 'device_blocked', target: me.id, device: dev?.id ?? null, result: 'blocked', detail: { reason: 'emulator', signs: signs.join(',') } }).catch(() => {});
  throw refusal('emulator');
}
