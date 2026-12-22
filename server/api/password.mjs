// Hesap şifresi (docs/SIFRE.md): how a password is kept, which ones are too easy, and how often one may be tried. The
// routes are in auth.mjs (POST /api/auth/password, POST /api/me/password).
//
// Kept only as `scrypt$N$r$p$salt$hash` (user_passwords, 316): a random salt each and OWASP's cost (32 MB, three passes).
// The parameters are in the row, so they can be raised later without locking anyone out. Neither the password nor the
// hash is ever logged, answered, exported (my-data-tables.mjs) or shown to staff.
//
// Tries. IDs are handed out in order and everyone sees them, so guessing is limited three ways, counted before the
// password is checked (many tries sent together get no extra ones) and given back when it was right:
//   - one ID or number from one connection: 10 wrong in 15 minutes;
//   - one ID or number from everywhere: 50 wrong in a day;
//   - one connection, whatever it tries: 60 wrong in an hour (one password tried on many IDs).
// A phone the account was already open on has counts of its own (10 in 15 minutes, 50 in a day) and is not held by the other three:
// a stranger's wrong guesses can't shut the owner out of their own phone. The counts are kept in otp_failures under
// keys of their own, so they never touch SMS or e-mail codes: signing in with a code always stays open.
// Counted by what was typed, not by the account it names: otherwise a lock reached with someone's number would show on
// their ID, telling whose number it is; and an ID nobody has is counted and refused exactly like a real one.
import crypto from 'node:crypto';
import { promisify } from 'node:util';

import { HttpError, db, sha, tx } from './core.mjs';

const scrypt = promisify(crypto.scrypt);
const COST = { N: 32768, r: 8, p: 3 };
const KEY_BYTES = 32;

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 64;

// --- Hashing ----------------------------------------------------------------------------------------------------
// Each hash holds one of libuv's four threads (files, DNS, zlib share them) for a fraction of a second: two at a time,
// and a short queue, so a flood of sign-ins can't stall the rest of the API.
const MAX_RUNNING = 2;
const MAX_WAITING = 60;
let running = 0;
const waiting = [];
async function slot(fn) {
  if (running >= MAX_RUNNING) {
    if (waiting.length >= MAX_WAITING) throw new HttpError(503, 'Şu an çok yoğunuz, birkaç saniye sonra tekrar dene');
    // The slot is handed over by the one that finished: `running` stays as it is.
    await new Promise((go) => waiting.push(go));
  } else running += 1;
  try {
    return await fn();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running -= 1;
  }
}
/** The same password typed on another keyboard (é as one letter or two) is the same password. */
const bytes = (password) => Buffer.from(password.normalize('NFKC'), 'utf8');
const derive = (password, salt, { N, r, p }, size) => slot(() => scrypt(bytes(password), salt, size, { N, r, p, maxmem: 256 * N * r }));

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await derive(password, salt, COST, KEY_BYTES);
  return ['scrypt', COST.N, COST.r, COST.p, salt.toString('base64url'), key.toString('base64url')].join('$');
}

/** What an ID without a password (or without an account) is checked against: the same work, never right. */
const NOBODY = ['scrypt', COST.N, COST.r, COST.p, crypto.randomBytes(16).toString('base64url'), crypto.randomBytes(KEY_BYTES).toString('base64url')].join('$');

/** Whether `password` is the one behind `hash`; with no hash the same time passes and the answer is no. */
export async function passwordMatches(password, hash) {
  const [, N, r, p, salt, key] = (hash ?? NOBODY).split('$');
  const want = Buffer.from(key, 'base64url');
  const got = await derive(password, Buffer.from(salt, 'base64url'), { N: Number(N), r: Number(r), p: Number(p) }, want.length);
  return crypto.timingSafeEqual(got, want) && !!hash;
}

// --- Too easy ---------------------------------------------------------------------------------------------------
/** Words people pick first; a password that is one of them with digits or signs around it ("Fenerbahce1907!") is refused. */
const COMMON = new Set(
  `password passw parola sifre sifrem sifreyok benimsifrem admin administrator root user kullanici login welcome hosgeldin merhaba selam
   similar similarclub similiar qwerty qwertyui qwertyuiop asdf asdfgh asdfghjk asdfghjkl zxcvbn zxcvbnm qazwsx qweasd qweasdzxc qwer
   fenerbahce galatasaray besiktas trabzonspor cimbom kartal ultraslan turkiye turkey ataturk istanbul ankara izmir azerbaycan azerbaijan baku
   iloveyou loveyou seniseviyorum seviyorum askim askimsin canim canimsin bebegim annem babam annecim babacim ailem allah bismillah
   dragon monkey football baseball superman batman pokemon princess sunshine master shadow michael ashley jordan letmein trustno abc abcd abcdef test deneme`.split(/\s+/),
);
const fold = (s) =>
  s
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '');
const ROWS = ['abcdefghijklmnopqrstuvwxyz', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm', '01234567890'];
const RUNS = [...ROWS, ...ROWS.map((r) => [...r].reverse().join(''))];
/** `s` without its keyboard and alphabet runs of 3 or more ("abc12345x" → "x") and with repeats said once ("aaaa" → "a"). */
function withoutRuns(s) {
  let out = '';
  for (let i = 0; i < s.length; ) {
    let n = 1;
    while (i + n < s.length && RUNS.some((r) => r.includes(s.slice(i, i + n + 1)))) n += 1;
    if (n < 3) {
      if (s[i] !== out.at(-1)) out += s[i];
      i += 1;
    } else i += n;
  }
  return out;
}

/** Why `password` can't be this account's, as a sentence, or null when it is fine. `u`: the users row. */
export function passwordProblem(password, u = {}) {
  if (typeof password !== 'string') return 'Şifreni yaz';
  const n = [...password].length;
  if (n < PASSWORD_MIN || n > PASSWORD_MAX) return `Şifre ${PASSWORD_MIN}–${PASSWORD_MAX} karakter olmalı`;
  if (password !== password.trim()) return 'Şifrenin başında ve sonunda boşluk olmasın';
  // Birth dates, phone numbers and IDs are all digits, and the first things anyone would try.
  if (!/[^\d\s]/.test(password)) return 'Şifre yalnızca rakamdan oluşmasın, harf de ekle';
  const easy = 'Bu şifre çok kolay tahmin edilir, başka bir şifre seç';
  const s = fold(password);
  if (new Set(s).size < 4 || withoutRuns(s).length < 4) return easy;
  const letters = s.replace(/[^\p{L}]/gu, '');
  const word = s.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');
  const leet = word.replace(/[013457@$]/g, (c) => ({ 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's' })[c]);
  if (COMMON.has(word) || COMMON.has(leet) || (letters.length >= 5 && COMMON.has(letters))) return easy;
  const digits = s.replace(/\D/g, '');
  const no = String(u.public_no ?? '');
  const phone = String(u.phone ?? '').replace(/\D/g, '').slice(-10);
  if ((no && digits.includes(no)) || (phone.length === 10 && digits.includes(phone))) return 'Şifrende kendi ID ya da telefon numaran olmasın';
  const name = fold(String(u.name ?? '')).replace(/[^\p{L}]/gu, '');
  if (name.length >= 3 && letters === name) return 'Şifren adın olmasın';
  return null;
}

// --- Tries ------------------------------------------------------------------------------------------------------
const MINUTE = 60_000;
const PER_CONNECTION = { max: 10, ms: 15 * MINUTE };
const PER_LOGIN = { max: 50, ms: 24 * 60 * MINUTE };
const PER_IP = { max: 60, ms: 60 * MINUTE };

/** The counts a sign-in try goes into. `login`: what was typed, in one form; `device`: a phone the account was open on. */
export const signInTries = (login, ip, device) =>
  device ? [{ key: `${login}:device:${device}`, ...PER_CONNECTION }, { key: `${login}:device:${device}:day`, ...PER_LOGIN }] : [{ key: `${login}:ip:${ip}`, ...PER_CONNECTION }, { key: login, ...PER_LOGIN }, { key: `ip:${ip}`, ...PER_IP }];
/** Trying the current password in Ayarlar, by account: a taken session can't guess it. */
export const changeTries = (uid) => [{ key: `change:${uid}`, ...PER_CONNECTION }];

const lockedText = (ms) => {
  const m = Math.max(1, Math.ceil(ms / MINUTE));
  return m < 60 ? `Çok fazla yanlış şifre denendi. ${m} dakika sonra tekrar dene.` : `Çok fazla yanlış şifre denendi. ${Math.ceil(m / 60)} saat sonra tekrar dene.`;
};

/**
 * Counts one try in every one of `tries` (all or none), before the password is checked. 429 when one is used up, with
 * how long it lasts. Returns `right()`, called when the password was right (the first count starts over, the others
 * get this try back), and `undo()`, when it could not be checked at all.
 */
export async function takeTry(tries) {
  const rows = tries.map((t) => ({ ...t, key: sha(`password:${t.key}`) }));
  await tx(async (c) => {
    // In one order everywhere, so two tries at once never wait for each other.
    for (const t of [...rows].sort((a, b) => (a.key < b.key ? -1 : 1))) {
      const r = await c.query(
        `INSERT INTO otp_failures (key, fails) VALUES ($1, 1)
         ON CONFLICT (key) DO UPDATE SET
           fails = CASE WHEN otp_failures.window_start > now() - make_interval(secs => $2) THEN otp_failures.fails + 1 ELSE 1 END,
           window_start = CASE WHEN otp_failures.window_start > now() - make_interval(secs => $2) THEN otp_failures.window_start ELSE now() END
         RETURNING fails, extract(epoch FROM window_start + make_interval(secs => $2) - now()) * 1000 AS left_ms`,
        [t.key, t.ms / 1000],
      );
      const { fails, left_ms: left } = r.rows[0];
      if (fails > t.max) throw Object.assign(new HttpError(429, lockedText(Number(left))), { extra: { code: 'password_locked' } });
    }
  });
  const back = (keys) => db.query('UPDATE otp_failures SET fails = greatest(fails - 1, 0) WHERE key = ANY($1::text[])', [keys]);
  return {
    async right() {
      await db.query('DELETE FROM otp_failures WHERE key = $1', [rows[0].key]);
      if (rows.length > 1) await back(rows.slice(1).map((t) => t.key));
    },
    undo: () => back(rows.map((t) => t.key)).catch((e) => console.error('password try not given back', e.message)),
  };
}
