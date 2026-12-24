// Checks an Apple identity token (Sign in with Apple on the iPhone) without any Apple library: the signature
// against Apple's published keys (JWKS, RS256, jwks.mjs), the issuer, the audience (one of APPLE_CLIENT_IDS:
// the app's bundle id, com.similarclub.app), the expiry and the nonce. The keys are kept as long as Apple's
// Cache-Control says.
//
// The nonce: the app makes a random one for every sign-in, gives Apple its SHA-256 (hex) and sends us the
// original; the token must carry that hash, so a token taken from somewhere else is useless without it.
//
// Apple may hide the address (a private relay address, …@privaterelay.appleid.com, that still reaches the
// person), may leave it out, and gives the name only on the first sign-in and only to the app, never in the
// token: the app sends that name along (`name`), and it is used only when a new account is opened.
//
// APPLE_JWKS_URL is for the tests only: it is honoured just for an http://127.0.0.1 or http://localhost
// address, so a production server always asks Apple itself.
import crypto from 'node:crypto';

import { HttpError, env } from './core.mjs';
import { idList, jwksKeys, jwksUrlOf, verifiedClaims } from './jwks.mjs';

const APPLE_JWKS = 'https://appleid.apple.com/auth/keys';
const ISSUER = 'https://appleid.apple.com';
/** Clock difference allowed between Apple and this server. */
const SKEW_S = 60;

/** The client ids whose tokens are accepted: the iOS app's bundle id (and a web Services ID if one is ever added). */
export const appleClientIds = () => idList(env.APPLE_CLIENT_IDS);

const keyFor = jwksKeys(jwksUrlOf(env.APPLE_JWKS_URL, APPLE_JWKS), "Apple'a şu an ulaşılamıyor, biraz sonra tekrar dene");
const bad = () => new HttpError(401, 'Apple girişi doğrulanamadı, tekrar dene');
const yes = (v) => v === true || v === 'true';

/** The SHA-256 (hex) the app gives Apple for the nonce it sends us. */
export const nonceHash = (raw) => crypto.createHash('sha256').update(raw).digest('hex');

/**
 * The checked claims of an Apple identity token: `{ sub, email, clientId }`. `email` is null when Apple left it out or
 * did not mark it verified (a private relay address is kept as it is); `clientId` is the app of ours the token is for.
 * `nonce` is the original the app made. Anything wrong is a 401; Apple unreachable (and no keys kept) is a 503.
 */
export async function verifyAppleIdToken(idToken, nonce, audiences = appleClientIds(), now = Date.now()) {
  const c = await verifiedClaims(idToken, keyFor, bad);
  const t = now / 1000;
  if (c.iss !== ISSUER) throw bad();
  const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
  const clientId = aud.find((a) => audiences.includes(a));
  if (!clientId) throw bad();
  if (typeof c.exp !== 'number' || c.exp + SKEW_S < t) throw bad();
  if (typeof c.iat === 'number' && c.iat - SKEW_S > t) throw bad();
  if (typeof c.sub !== 'string' || !/^[0-9A-Za-z._-]{1,255}$/.test(c.sub)) throw bad();
  if (typeof nonce !== 'string' || nonce.length < 16 || nonce.length > 128 || typeof c.nonce !== 'string') throw bad();
  const want = Buffer.from(nonceHash(nonce));
  const got = Buffer.from(c.nonce);
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) throw bad();
  const email = typeof c.email === 'string' && c.email.length <= 320 && yes(c.email_verified ?? true) ? c.email : null;
  return { sub: c.sub, email, clientId };
}
