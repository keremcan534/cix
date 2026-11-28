// API oyunları: the pure rules of third-party games (game-providers.mjs, docs/API_OYUNLARI.md). What a provider's
// launch address may hold and how it is filled in, the signature of a provider's wallet call, the shape of its body,
// the player id a provider sees instead of ours, and the two live settings (Canlı ayarlar › API oyunları). Pure
// (node:crypto only, no database, no core.mjs), so the registry and the tests import it.
import crypto from 'node:crypto';

export const GAME_API_GROUP = 'API oyunları';
/** A provider's or a game's status: off for everyone, staff (admin accounts only, to try it), on for everyone. */
export const STATUSES = Object.freeze(['off', 'staff', 'on']);
export const ORIENTATIONS = Object.freeze(['portrait', 'landscape']);
/** The games section's shelves: id → what the app may write. */
export const CATEGORIES = Object.freeze({ slot: 'Slot', crash: 'Crash', kart: 'Kart', masa: 'Masa', arcade: 'Arcade', bulmaca: 'Bulmaca', spor: 'Spor', diger: 'Diğer' });
/** What a launch address may hold; {token} is required. */
export const PLACEHOLDERS = Object.freeze(['token', 'game', 'lang', 'player', 'lobby']);
export const ACTIONS = Object.freeze(['authenticate', 'balance', 'debit', 'credit', 'rollback']);
/** The wallet calls that move or read money: a free provider (money = false) may only authenticate. */
export const MONEY_ACTIONS = Object.freeze(['balance', 'debit', 'credit', 'rollback']);
/** How long a launch's token lets the provider take bets (a credit or rollback after it still settles). */
export const SESSION_HOURS = 6;
/** A wallet call's X-Timestamp may be this far from our clock, either way. */
export const SIGNATURE_WINDOW_S = 300;
export const CURRENCY = 'COIN';
export const LANG = 'tr';

export const PROVIDER_ID = /^[a-z0-9][a-z0-9-]{1,23}$/;
export const GAME_ID = /^[a-z0-9][a-z0-9-]{1,39}$/;
/** The provider's own code for a game: what {game} becomes. */
export const GAME_CODE = /^[A-Za-z0-9._:/-]{1,100}$/;
/** A provider's transaction and round ids. */
export const TX_ID = /^[A-Za-z0-9._:-]{1,100}$/;
export const TOKEN = /^[A-Za-z0-9_-]{20,100}$/;

/** The ledger ref of a provider's transaction: server-made (a ':' no client ref may hold), unique per provider. */
export const ledgerRef = (provider, txId) => `gp:${provider}:${txId}`;

/** The id `provider` knows a person by: an HMAC of our id with the provider's salt, which never leaves the server. */
export const playerOf = (salt, userId) => crypto.createHmac('sha256', String(salt)).update(String(userId)).digest('hex').slice(0, 32);

const PLACEHOLDER = /\{([a-z]+)\}/g;
const SAMPLE = { token: 'T0KEN', game: 'game-1', lang: LANG, player: 'p1', lobby: 'similarclub://oyunlar' };

/** The launch address filled in: each placeholder becomes its value, URL-encoded. */
export const launchUrlOf = (template, values) => String(template).replace(PLACEHOLDER, (all, k) => (PLACEHOLDERS.includes(k) ? encodeURIComponent(String(values[k] ?? '')) : all));

/**
 * Why `v` can't be a launch address (Turkish, for the panel), or null: https only, at most 500 characters, {token}
 * in it, no placeholder other than PLACEHOLDERS, no user name or password, a real host.
 */
export function launchUrlError(v) {
  if (typeof v !== 'string' || !v.trim()) return 'Açılış adresi gerekli';
  const s = v.trim();
  if (s.length > 500) return 'Açılış adresi en çok 500 karakter olabilir';
  if (!s.startsWith('https://')) return 'Açılış adresi https:// ile başlamalı';
  if (!s.includes('{token}')) return 'Açılış adresinde {token} olmalı';
  const unknown = [...s.matchAll(PLACEHOLDER)].map((m) => m[1]).filter((k) => !PLACEHOLDERS.includes(k));
  if (unknown.length) return `Açılış adresinde bilinmeyen alan: {${unknown[0]}}. Kullanılabilenler: ${PLACEHOLDERS.map((k) => `{${k}}`).join(' ')}`;
  const filled = launchUrlOf(s, SAMPLE);
  if (/[{}\s]/.test(filled)) return 'Açılış adresinde boşluk ya da kapanmamış süslü parantez var';
  let u;
  try {
    u = new URL(filled);
  } catch {
    return 'Açılış adresi geçerli bir adres değil';
  }
  if (u.protocol !== 'https:' || !u.hostname.includes('.')) return 'Açılış adresi https:// ile başlayan gerçek bir adres olmalı';
  if (u.username || u.password) return 'Açılış adresinde kullanıcı adı ya da şifre olamaz';
  return null;
}

/** A game's icon: an https address of at most 500 characters, or null for none. Why not (Turkish), or null. */
export function iconError(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v !== 'string' || v.length > 500) return 'İkon adresi en çok 500 karakter olabilir';
  try {
    const u = new URL(v);
    if (u.protocol !== 'https:' || u.username || u.password) return 'İkon adresi https:// ile başlamalı';
  } catch {
    return 'İkon adresi geçerli bir adres değil';
  }
  return null;
}

/** The signature a provider sends in X-Signature: hex HMAC-SHA256 of "<timestamp>.<raw body>" with its secret. */
export const signatureOf = (secret, timestamp, raw) => crypto.createHmac('sha256', String(secret)).update(`${timestamp}.${raw}`).digest('hex');

/**
 * Why a wallet call's signature is refused ('bad_signature', 'bad_timestamp'), or null when it holds. Compared in
 * constant time on the raw body as it arrived; the timestamp is unix seconds within SIGNATURE_WINDOW_S of `now` (ms).
 */
export function signatureError({ secret, timestamp, signature, raw, now = Date.now() }) {
  const ts = typeof timestamp === 'string' && /^\d{1,12}$/.test(timestamp.trim()) ? Number(timestamp.trim()) : NaN;
  if (!Number.isSafeInteger(ts) || Math.abs(now / 1000 - ts) > SIGNATURE_WINDOW_S) return 'bad_timestamp';
  const given = Buffer.from(typeof signature === 'string' ? signature.trim().toLowerCase() : '', 'utf8');
  const want = Buffer.from(signatureOf(secret, timestamp.trim(), raw), 'utf8');
  return given.length === want.length && crypto.timingSafeEqual(given, want) ? null : 'bad_signature';
}

const idOf = (v) => (typeof v === 'string' && TX_ID.test(v) ? v : null);

/**
 * A wallet call's body, checked: { action, token, txId, roundId, amount, refTxId } (null where the action has none),
 * or null when it is malformed. debit: txId, roundId, a whole amount ≥ 1; credit: txId, roundId, a whole amount ≥ 0;
 * rollback: txId, refTxId (roundId optional). The bet limit is the live setting's, checked by the route.
 */
export function walletBodyOf(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return null;
  const action = ACTIONS.includes(b.action) ? b.action : null;
  if (!action || typeof b.token !== 'string' || !TOKEN.test(b.token)) return null;
  const out = { action, token: b.token, txId: null, roundId: null, amount: null, refTxId: null };
  if (action === 'authenticate' || action === 'balance') return out;
  out.txId = idOf(b.txId);
  if (!out.txId) return null;
  if (action === 'rollback') {
    out.refTxId = idOf(b.refTxId);
    if (!out.refTxId || out.refTxId === out.txId) return null;
    if (b.roundId !== undefined && b.roundId !== null && !(out.roundId = idOf(b.roundId))) return null;
    return out;
  }
  out.roundId = idOf(b.roundId);
  if (!out.roundId || !Number.isSafeInteger(b.amount) || b.amount < (action === 'debit' ? 1 : 0)) return null;
  out.amount = b.amount;
  return out;
}

/** What a repeated txId is compared on: the same call again is a replay, anything else a conflict. */
export const requestOf = (w) => ({ action: w.action, roundId: w.roundId, amount: w.amount, refTxId: w.refTxId });
export const sameRequest = (a, b) => !!a && !!b && a.action === b.action && (a.roundId ?? null) === (b.roundId ?? null) && (a.amount ?? null) === (b.amount ?? null) && (a.refTxId ?? null) === (b.refTxId ?? null);

/** Open to `user` now: on for everyone, or staff and an admin account. */
export const openFor = (status, user) => status === 'on' || (status === 'staff' && user?.role === 'admin');

/**
 * Canlı ayarlar › API oyunları (live-registry.mjs): the biggest bet one debit may take, and how many times its stakes
 * a round may pay at most (a leaked secret can't mint more than that, and only in game coins).
 */
export const GAME_API_AMOUNTS = Object.freeze({
  provider_max_bet: {
    group: GAME_API_GROUP,
    field: 'providerMaxBet',
    label: 'API oyunları: en yüksek bahis',
    default: 10_000,
    bounds: { min: 1, max: 1_000_000, step: 1 },
    unit: ' jeton',
    help: 'Bir sağlayıcının tek bahiste (debit) alabileceği en çok jeton. Fazlası reddedilir, hiçbir şey düşmez. Önce oyun jetonundan, sonra jetondan alınır; kazanç yalnız oyun jetonu olarak ödenir. Yükseltmek iki kez onay ister.',
    text: (a, b) => `API oyunlarında tek bahis en çok ${a} → ${b} jeton.`,
  },
  provider_max_win_x: {
    group: GAME_API_GROUP,
    field: 'providerMaxWinX',
    label: 'API oyunları: bir turda en çok kazanç (bahsin katı)',
    default: 500,
    bounds: { min: 1, max: 10_000, step: 1 },
    unit: ' kat',
    help: 'Bir turun bütün kazançları o turdaki bahislerin en çok bu kadar katı olabilir; fazlası reddedilir. Sağlayıcının anahtarı çalınsa bile bundan fazla oyun jetonu yazılamaz. Yükseltmek iki kez onay ister.',
    text: (a, b) => `API oyunlarında bir turun kazancı en çok bahsin ${a} → ${b} katı.`,
  },
});
