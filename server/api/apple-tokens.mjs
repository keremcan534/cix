// Taking the "Apple ile giriş" permission back when an account is erased (App Store guideline 5.1.1(v),
// docs/HESAP_SILME.md). Apple's side (developer.apple.com, Sign in with Apple REST API, read 24 Dec 2026):
//   POST /auth/token   the app's authorization code (one use, 5 minutes) → a refresh token
//   POST /auth/revoke  the refresh token → 200, also when it was invalid already
//
//   sign-in   keepAppleToken: after the sign-in is answered, the code becomes a refresh token, kept encrypted
//             (apple_tokens). An older app sends no code: it signs in as before and nothing is kept.
//   erasure   releaseAppleToken, inside eraseAccount's transaction: the row leaves the account and is due. A waiting
//             account (7 days) keeps its token: the person may come back.
//   after     the sweep asks Apple. The erasure never waits for it: Apple unreachable or our key refused, the row stays
//             and is tried again, later each time (at most a day apart), until Apple takes it.
//   The same Apple account signs in again before that: its row goes to the new account, whose permission is the same one.
//
// Settings (all three needed, else off: nothing is kept or asked, sign-in and erasure work as before):
//   APPLE_SIGNIN_KEY_B64   the "Sign in with Apple" key, the .p8 file base64-encoded
//   APPLE_SIGNIN_KEY_ID    its Key ID (10 characters)
//   APPLE_SIGNIN_TEAM_ID   the Team ID; APNS_TEAM_ID (the same team) when empty
//   APPLE_REVOKE_SWEEP_MS  how often due rows are looked for (default 5 min)
// The encryption key is derived from the .p8, so a copy of the database alone opens no token. With another .p8 the tokens
// kept before can't be read: each is replaced at that person's next sign-in, a due one is dropped.
//
// APPLE_AUTH_URL is for the tests only: honoured just for an address on this machine. A token, a code or Apple's answer is
// never logged, only its error word.
import crypto from 'node:crypto';

import { db, env, tx } from './core.mjs';
import { jwksUrlOf } from './jwks.mjs';

const ISSUER = 'https://appleid.apple.com';
const AUTH = jwksUrlOf(env.APPLE_AUTH_URL, `${ISSUER}/auth`);
const TIMEOUT_MS = 10_000;

const KEY = (() => {
  const raw = String(env.APPLE_SIGNIN_KEY_B64 ?? '').trim();
  const keyId = String(env.APPLE_SIGNIN_KEY_ID ?? '').trim();
  const team = String(env.APPLE_SIGNIN_TEAM_ID || env.APNS_TEAM_ID || '').trim();
  if (!raw || !keyId || !team) return null;
  try {
    const key = crypto.createPrivateKey(Buffer.from(raw, 'base64').toString('utf8'));
    if (key.asymmetricKeyType === 'ec') {
      const secret = Buffer.from(crypto.hkdfSync('sha256', key.export({ type: 'pkcs8', format: 'der' }), '', 'similar apple_tokens', 32));
      return { key, keyId, team, secret };
    }
  } catch {
    // Reported below without the value.
  }
  console.error('APPLE_SIGNIN_KEY_B64 is not an Apple .p8 key: Apple permissions are not taken back');
  return null;
})();
export const appleRevokeOn = () => !!KEY;

const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
/** Apple's client_secret: a short-lived JWT (ES256) for app `clientId`. */
function clientSecret(clientId) {
  const now = Math.floor(Date.now() / 1000);
  const body = `${part({ alg: 'ES256', kid: KEY.keyId })}.${part({ iss: KEY.team, iat: now, exp: now + 300, aud: ISSUER, sub: clientId })}`;
  return `${body}.${crypto.sign('sha256', Buffer.from(body), { key: KEY.key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
}

const hashOf = (sub) => crypto.createHash('sha256').update(sub).digest('hex');

/** AES-256-GCM, bound to the row it belongs to: "iv.tag.text", base64url. */
function seal(token, hash) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', KEY.secret, iv).setAAD(Buffer.from(hash));
  const text = Buffer.concat([c.update(token, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), text].map((b) => b.toString('base64url')).join('.');
}
/** The token, or null when this key didn't seal it. */
function open(sealed, hash) {
  try {
    const [iv, tag, text] = sealed.split('.').map((s) => Buffer.from(s, 'base64url'));
    const d = crypto.createDecipheriv('aes-256-gcm', KEY.secret, iv, { authTagLength: 16 }).setAAD(Buffer.from(hash)).setAuthTag(tag);
    return Buffer.concat([d.update(text), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/** One call to Apple: `{ ok, body, error }`; `error` is Apple's word, `http_<status>` or 'unreachable'. Never throws. */
async function ask(path, clientId, fields) {
  try {
    const r = await fetch(`${AUTH}/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret(clientId), ...fields }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = await r.json().catch(() => null);
    if (r.ok) return { ok: true, body };
    const word = body?.error;
    return { ok: false, error: r.status === 400 && typeof word === 'string' && /^[a-z_]{1,40}$/.test(word) ? word : `http_${r.status}` };
  } catch {
    return { ok: false, error: 'unreachable' };
  }
}

/** The Apple id an id_token names. Read without its signature: it came straight from Apple, over TLS. */
function subOf(idToken) {
  try {
    return JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString('utf8')).sub;
  } catch {
    return null;
  }
}

/**
 * Writes what a sign-in of Apple account `sub` changes: its row belongs to the account that signs in with it now, with
 * the new token when there is one. An account erased meanwhile (between the sign-in and Apple's answer) leaves the new
 * token due at once.
 */
const attach = (sub, clientId, token) =>
  tx(async (c) => {
    const hash = hashOf(sub);
    const holder = async () => (await c.query("SELECT user_id FROM auth_identities WHERE provider = 'apple' AND subject = $1", [sub])).rows[0]?.user_id ?? null;
    let user = await holder();
    // The account's row first, as an erasure takes it: one under way finishes, and then the sign-in way is gone.
    if (user) {
      await c.query('SELECT 1 FROM users WHERE id = $1 FOR KEY SHARE', [user]);
      user = await holder();
    }
    if (token) {
      await c.query(
        `INSERT INTO apple_tokens (subject_hash, user_id, client_id, token_enc, revoke_at) VALUES ($1, $2::uuid, $3, $4, CASE WHEN $2::uuid IS NULL THEN now() END)
         ON CONFLICT (subject_hash) DO UPDATE SET user_id = EXCLUDED.user_id, client_id = EXCLUDED.client_id, token_enc = EXCLUDED.token_enc,
               revoke_at = EXCLUDED.revoke_at, tries = 0, updated_at = now()`,
        [hash, user, clientId, seal(token, hash)],
      );
    } else if (user) await c.query('UPDATE apple_tokens SET user_id = $2, revoke_at = NULL, tries = 0 WHERE subject_hash = $1 AND revoke_at IS NOT NULL', [hash, user]);
  });

/**
 * After a sign-in with Apple (`a`: verifyAppleIdToken's answer, `code`: what the app sent, if anything): keeps the token
 * the permission is taken back with. Not awaited by the sign-in, which never fails or waits because of it.
 */
export async function keepAppleToken(a, code) {
  if (!KEY) return;
  try {
    await attach(a.sub, a.clientId, null);
    if (typeof code !== 'string' || !/^[\w.~+/=-]{1,2048}$/.test(code)) return;
    const r = await ask('token', a.clientId, { grant_type: 'authorization_code', code });
    if (!r.ok) return console.error('apple token', r.error);
    const token = r.body?.refresh_token;
    // The code must be this person's: another's would have their permission taken back with this account.
    if (typeof token !== 'string' || !token || subOf(r.body.id_token) !== a.sub) return console.error('apple token', 'unexpected answer');
    await attach(a.sub, a.clientId, token);
  } catch (e) {
    console.error('apple token', e.message);
  }
}

/** Account erasure (social.mjs eraseAccount, same transaction `c`): the token leaves the account and is due at Apple. */
export async function releaseAppleToken(c, id) {
  const r = await c.query('UPDATE apple_tokens SET user_id = NULL, revoke_at = now(), tries = 0 WHERE user_id = $1', [id]);
  // Once the transaction is over; the timer's next round finds it if this one is too early.
  if (r.rowCount) setTimeout(() => void sweep(), 1000).unref();
}

/** Asks Apple to take back the permissions that are due; returns how many went. */
export async function revokeDue() {
  if (!KEY) return 0;
  const due = (await db.query('SELECT subject_hash, client_id, token_enc FROM apple_tokens WHERE revoke_at <= now() ORDER BY revoke_at LIMIT 200')).rows;
  let n = 0;
  for (const x of due) {
    // Only the row as it was read: a sign-in meanwhile may have put a new token in it.
    const same = [x.subject_hash, x.token_enc];
    const token = open(x.token_enc, x.subject_hash);
    const r = token === null ? { ok: false, error: 'unreadable' } : await ask('revoke', x.client_id, { token, token_type_hint: 'refresh_token' });
    if (r.ok || r.error === 'invalid_grant' || r.error === 'unreadable') {
      // invalid_grant: the token is dead already. Unreadable: sealed with an earlier key, no later try can read it.
      if (!r.ok) console.error('apple revoke dropped', r.error);
      await db.query('DELETE FROM apple_tokens WHERE subject_hash = $1 AND token_enc = $2', same);
      if (r.ok) n++;
      continue;
    }
    console.error('apple revoke', r.error);
    // 5 minutes, then twice as long each time, at most a day.
    await db.query(
      `UPDATE apple_tokens SET tries = tries + 1, revoke_at = now() + least(interval '1 day', interval '5 minutes' * power(2, least(tries, 10)))
        WHERE subject_hash = $1 AND token_enc = $2 AND revoke_at IS NOT NULL`,
      same,
    );
    // Apple is down or refuses our key: the others would fare the same now.
    if (r.error !== 'invalid_request') break;
  }
  return n;
}

let timer = null;
let running = null;
const sweep = () => (running ??= revokeDue().catch((e) => console.error('apple revoke sweep', e.message)).finally(() => (running = null)));
export function startAppleRevokes() {
  if (!KEY) return;
  void sweep();
  timer ??= setInterval(sweep, Math.max(100, Number(env.APPLE_REVOKE_SWEEP_MS) || 300_000));
  timer.unref();
}
export const stopAppleRevokes = () => (clearInterval(timer), (timer = null));
