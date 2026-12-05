// RS256 ID tokens checked against a provider's published keys (JWKS), shared by Google (google.mjs) and Apple
// (apple.mjs) sign-in. The keys are fetched once and kept as long as the provider's Cache-Control says (an
// unknown key id fetches them again, at most once a minute, for the provider's key rotation).
import crypto from 'node:crypto';

import { HttpError } from './core.mjs';

const REFETCH_MS = 60_000;
/** A test JWKS address is honoured only on this machine, so a production server always asks the provider itself. */
const LOCAL = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//;
export const jwksUrlOf = (testUrl, real) => (LOCAL.test(testUrl ?? '') ? testUrl : real);

/**
 * A key source for one provider: `keyFor(kid)` gives its public key, or null. `unreachable` is the 503 message
 * when the provider can't be reached and no keys are kept.
 */
export function jwksKeys(url, unreachable) {
  let keys = new Map();
  let keysUntil = 0;
  let lastFetch = 0;
  let fetching = null;

  async function fetchKeys() {
    lastFetch = Date.now();
    let res;
    try {
      res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    } catch {
      throw new HttpError(503, unreachable);
    }
    if (!res.ok) throw new HttpError(503, unreachable);
    const body = await res.json().catch(() => ({}));
    const next = new Map();
    for (const jwk of Array.isArray(body.keys) ? body.keys : []) {
      if (jwk.kty !== 'RSA' || typeof jwk.kid !== 'string' || (jwk.alg && jwk.alg !== 'RS256')) continue;
      try {
        next.set(jwk.kid, crypto.createPublicKey({ key: { kty: 'RSA', n: jwk.n, e: jwk.e }, format: 'jwk' }));
      } catch {
        // A malformed key is skipped; the others still work.
      }
    }
    const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') ?? '')?.[1] ?? 3600);
    keys = next;
    keysUntil = Date.now() + Math.min(Math.max(maxAge, 60), 86_400) * 1000;
  }

  /** The key for `kid`; fresh keys when the cache is old or the id is new (the provider rotated its keys). */
  return async function keyFor(kid) {
    const stale = Date.now() > keysUntil;
    if (stale || (!keys.has(kid) && Date.now() - lastFetch > REFETCH_MS)) {
      fetching ??= fetchKeys().finally(() => (fetching = null));
      try {
        await fetching;
      } catch (e) {
        // Provider unreachable: keys that are only a little old still verify.
        if (!keys.size) throw e;
      }
    }
    return keys.get(kid) ?? null;
  };
}

/**
 * The claims of an RS256 token whose signature `keyFor` verifies; `bad()` makes the error for anything wrong.
 * The caller checks the claims (issuer, audience, times).
 */
export async function verifiedClaims(token, keyFor, bad) {
  if (typeof token !== 'string' || token.length > 4096) throw bad();
  const pieces = token.split('.');
  if (pieces.length !== 3 || pieces.some((p) => !/^[A-Za-z0-9_-]+$/.test(p))) throw bad();
  const part = (s) => {
    try {
      return JSON.parse(Buffer.from(s, 'base64url').toString('utf8'));
    } catch {
      throw bad();
    }
  };
  const [h, p, s] = pieces;
  const header = part(h);
  if (!header || header.alg !== 'RS256' || typeof header.kid !== 'string') throw bad();
  const key = await keyFor(header.kid);
  if (!key) throw bad();
  if (!crypto.verify('RSA-SHA256', Buffer.from(`${h}.${p}`), key, Buffer.from(s, 'base64url'))) throw bad();
  const c = part(p);
  if (!c || typeof c !== 'object') throw bad();
  return c;
}

/** A comma-separated env list, trimmed, empties dropped. */
export const idList = (v) =>
  String(v ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
