// What our own web games share (Yörünge, orbit.mjs; Rüzgâr, wind.mjs): the games wallet as their provider's server
// would call it, whose launch a page's token is, and the photos they show under made-up names. A game of ours is a
// provider's game like any other (API oyunları): no coin of it moves anywhere but through these signed calls.
import crypto from 'node:crypto';
import { Readable } from 'node:stream';

import { HttpError, db, sha } from './core.mjs';
import { GAME_WALLET_PATH, gameWallet } from './game-providers.mjs';
import { TOKEN, signatureOf } from './game-provider-rules.mjs';
import { keyOf, sendFile } from './media.mjs';
import { THUMB_PX, sendThumb, wantsThumb } from './thumbs.mjs';

export const SESSION_MS = 6 * 3_600_000;
/** An HttpError whose answer carries `extra` beside the sentence. */
export const refusal = (code, message, extra) => Object.assign(new HttpError(code, message), { extra });
export const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
/** The wallet said no (nothing moved), as opposed to an error nobody knows the outcome of. */
export const isRefusal = (e) => e instanceof HttpError && e.extra?.ok === false && e.code < 500;
/** The wallet will never take this call: no such launch (the account was deleted), or the round is closed there. */
export const FINAL = new Set(['token_invalid', 'round_not_found', 'round_settled', 'tx_conflict']);
export const SESSION_OVER = 'Oturumun bitti. Oyunu kapatıp yeniden aç.';

/** Tries a write until the database takes it (30 tries: half a minute); what is left after that is the sweep's. */
export async function stubborn(fn, tries = 30) {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= tries) throw e;
      await sleepMs(Math.min(1_000, 100 * (i + 1)));
    }
  }
}

/**
 * The wallet and the launches of our game at `provider`. `words`: the sentence of each of the wallet's refusals
 * (`game_closed`, `insufficient_funds`, …).
 */
export function ownGame(provider, words) {
  const WORDS = { token_invalid: SESSION_OVER, token_expired: SESSION_OVER, player_blocked: 'Bu hesapla oynanamıyor', insufficient_funds: 'Jetonun yetmiyor', ...words };

  /** One signed call to the API games wallet, through the same door as any provider's server (game-providers.mjs). */
  async function wallet(body) {
    const secret = (await db.query('SELECT secret FROM game_providers WHERE id = $1', [provider])).rows[0]?.secret;
    if (!secret) throw refusal(409, 'game_closed', { ok: false });
    const raw = JSON.stringify(body);
    const ts = String(Math.floor(Date.now() / 1000));
    const req = Object.assign(Readable.from([Buffer.from(raw)]), { headers: { 'x-timestamp': ts, 'x-signature': signatureOf(secret, ts, raw) }, socket: { remoteAddress: '127.0.0.1' } });
    return gameWallet(req, new URL(`http://wallet${GAME_WALLET_PATH}${provider}`));
  }
  /** The wallet's refusal as the page shows it (`why`: its code); any other error as it is. */
  const said = (e) => (isRefusal(e) ? refusal(e.code === 401 ? 503 : e.code, WORDS[e.message] ?? 'Oyun şu an açılmıyor. Biraz sonra tekrar dene.', { why: e.message }) : e);

  /** The last balance the wallet told of each person watching, for the page. */
  const balances = new Map();
  /** Launch tokens seen by this process: hash → { uid, name, until }. */
  const sessions = new Map();
  /** Whose launch this is; the wallet checks a token the first time (and again on every bet). */
  async function sessionOf(token, fresh = false) {
    if (typeof token !== 'string' || !TOKEN.test(token)) throw refusal(400, WORDS.token_invalid, { why: 'token_invalid' });
    const key = sha(token);
    const now = Date.now();
    const known = sessions.get(key);
    if (known && known.until > now && !fresh) return known;
    let a;
    try {
      a = await wallet({ action: 'authenticate', token });
    } catch (e) {
      throw said(e);
    }
    const row = (await db.query('SELECT user_id FROM game_sessions WHERE token_hash = $1', [key])).rows[0];
    if (!row) throw refusal(403, WORDS.token_invalid, { why: 'token_invalid' });
    if (sessions.size > 5_000) for (const [k, s] of sessions) if (s.until <= now) sessions.delete(k);
    const s = { uid: row.user_id, name: a.name, until: now + SESSION_MS };
    sessions.set(key, s);
    balances.set(s.uid, a.balance);
    return s;
  }
  return { wallet, said, sessionOf, balances };
}

// --- Photos ------------------------------------------------------------------------------------------------------
// A photo's own address has the person's id in it, so a page gets a made-up one.
/** Made-up name → the stored photo, for the people lately shown. The names are this process's own (SALT): the same
    photo keeps its name, so a phone loads it once. */
const faces = new Map();
const SALT = crypto.randomBytes(16).toString('hex');
const MAX_FACES = 5_000;
export function faceName(url) {
  const key = keyOf(url);
  if (!key) return null;
  const f = sha(`${SALT}${key}`).slice(0, 24);
  // The latest seen last: the ones nobody has asked for the longest go first.
  faces.delete(f);
  faces.set(f, key);
  if (faces.size > MAX_FACES) faces.delete(faces.keys().next().value);
  return f;
}
/** GET or HEAD /api/orbit/face/<f> (index.mjs). No sign-in: the name can't be guessed, as a stored file's address. */
export async function sendFace(req, res, f) {
  const key = faces.get(f) ?? '';
  if (wantsThumb(key, String(THUMB_PX))) return sendThumb(req, res, key);
  return sendFile(req, res, key);
}
