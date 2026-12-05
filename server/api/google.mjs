// Checks a Google ID token (Sign in with Google on the phone) without any Google library: the signature
// against Google's published keys (JWKS, RS256, jwks.mjs), the issuer, the audience (one of GOOGLE_CLIENT_IDS),
// the expiry and a verified e-mail. The keys are kept as long as Google's Cache-Control says.
//
// GOOGLE_CLIENT_IDS lists every client id whose tokens are accepted: the web client id (Android asks Google for
// a token for it) and the iOS client id (an iPhone's token carries its own client id as the audience).
//
// GOOGLE_JWKS_URL is for the tests only: it is honoured just for an http://127.0.0.1 or http://localhost
// address, so a production server always asks Google itself.
import { HttpError, env } from './core.mjs';
import { idList, jwksKeys, jwksUrlOf, verifiedClaims } from './jwks.mjs';

const GOOGLE_JWKS = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);
/** Clock difference allowed between Google and this server. */
const SKEW_S = 60;

/** The client ids whose tokens are accepted (the web client id; the Android and iOS ones too if listed). */
export const googleClientIds = () => idList(env.GOOGLE_CLIENT_IDS);

const keyFor = jwksKeys(jwksUrlOf(env.GOOGLE_JWKS_URL, GOOGLE_JWKS), "Google'a şu an ulaşılamıyor, biraz sonra tekrar dene");
const bad = () => new HttpError(401, 'Google girişi doğrulanamadı, tekrar dene');

/**
 * The checked claims of a Google ID token: `{ sub, email, name, givenName }`. Anything wrong is a 401; Google
 * unreachable (and no keys kept) is a 503.
 */
export async function verifyGoogleIdToken(idToken, audiences = googleClientIds(), now = Date.now()) {
  const c = await verifiedClaims(idToken, keyFor, bad);
  const t = now / 1000;
  if (!ISSUERS.has(c.iss)) throw bad();
  const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
  if (!aud.some((a) => audiences.includes(a))) throw bad();
  if (typeof c.exp !== 'number' || c.exp + SKEW_S < t) throw bad();
  if (typeof c.iat === 'number' && c.iat - SKEW_S > t) throw bad();
  if (c.email_verified !== true && c.email_verified !== 'true') throw bad();
  if (typeof c.sub !== 'string' || !/^[0-9A-Za-z_-]{1,255}$/.test(c.sub)) throw bad();
  return {
    sub: c.sub,
    email: typeof c.email === 'string' ? c.email.slice(0, 320) : null,
    name: typeof c.name === 'string' ? c.name : '',
    givenName: typeof c.given_name === 'string' ? c.given_name : '',
  };
}
