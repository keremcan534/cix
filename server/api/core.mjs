// Shared pieces of the API: configuration, the Postgres pool, migrations, errors, transactions, the wallet
// primitives (move, once), sessions and sign-in checks, rate limits and input validation. Route files import
// from here.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { CONTACT_MESSAGE, checkText } from './contact-filter.mjs';
import { SWEAR_MESSAGE, checkSwear } from './swear-filter.mjs';
import { shownGender, womanDay } from './woman-rule.mjs';

export const env = process.env;
// The Google Play service account key (purchases, VIP, refunds read GOOGLE_SERVICE_ACCOUNT, its JSON). server.yml
// writes it from the GOOGLE_SERVICE_ACCOUNT secret base64-encoded (one line, no quotes) as GOOGLE_SERVICE_ACCOUNT_B64,
// like the Firebase key; a key given as plain JSON wins.
if (!String(env.GOOGLE_SERVICE_ACCOUNT ?? '').trim() && String(env.GOOGLE_SERVICE_ACCOUNT_B64 ?? '').trim()) {
  const json = Buffer.from(env.GOOGLE_SERVICE_ACCOUNT_B64.trim(), 'base64').toString('utf8');
  try {
    if (JSON.parse(json).client_email) env.GOOGLE_SERVICE_ACCOUNT = json;
    else throw new Error('no client_email');
  } catch {
    console.error('GOOGLE_SERVICE_ACCOUNT_B64 is not a service account key: Google Play payments stay off');
  }
}

/** Milliseconds from the environment: a whole number ≥ 0 (0 turns the limit off), else the default. */
const msOf = (v, fallback) => (v !== undefined && v !== '' && Number.isSafeInteger(Number(v)) && Number(v) >= 0 ? Number(v) : fallback);
/**
 * The pool's limits, so a slow statement or a lock held too long fails its own request instead of holding a
 * connection until all of them are taken and every route (/api/health too) waits forever:
 *   PG_CONNECT_TIMEOUT_MS   waiting for a free connection (all PG_POOL in use) or for Postgres to answer (10 s)
 *   PG_STATEMENT_TIMEOUT_MS one statement, lock waits included (60 s; far above any request's own statements)
 *   PG_IDLE_TX_TIMEOUT_MS   a transaction left open with nothing running (60 s)
 *   PG_LOCK_TIMEOUT_MS      one lock wait (off: the statement limit covers it)
 * Jobs that may run longer raise them for their own transaction with SET LOCAL (longJob: migrations, the money
 * check, the data copy). 0 turns a limit off.
 */
export const PG_LIMITS = {
  connect: msOf(env.PG_CONNECT_TIMEOUT_MS ?? env.PG_ACQUIRE_MS, 10_000),
  statement: msOf(env.PG_STATEMENT_TIMEOUT_MS, 60_000),
  idleTx: msOf(env.PG_IDLE_TX_TIMEOUT_MS, 60_000),
  lock: msOf(env.PG_LOCK_TIMEOUT_MS, 0),
};
/**
 * Prepared statements. Postgres parses and plans an unnamed statement on every call, and for this API's small indexed
 * reads that was most of the database's work: under scenario-load.mjs (300 users, Dec 2026) planning took 28 s against
 * about 10 s of running, and the sign-in and ban checks every request makes cost 0.47 ms and 0.85 ms instead of 0.14 ms.
 * A text with values ($1…, already one statement on the extended protocol) is sent as a named statement from its
 * second use on: each connection parses it once and Postgres keeps its plan where the plan doesn't depend on the
 * values (plan_cache_mode auto keeps planning a statement whose best plan does). A text run only once (values written
 * into it) stays unnamed. At most PREPARED_TEXTS names in all and PREPARED_PER_CONNECTION per connection: each costs
 * that Postgres backend some memory. PG_PREPARE=0 turns it off; a pooler between the API and Postgres that hands one
 * server connection to several clients (PgBouncer in transaction mode) needs that.
 *
 * A kept (generic) plan is made for no value in particular. Where one person can own hundreds of thousands of rows (a
 * host's gifts, a much-followed account's follows, a bank's ledger) or a filter ORs columns of different indexes, it
 * can be thousands of times slower than a plan made for the value at hand: measured on a skewed copy (5 Dec 2026,
 * docs/YUK_TESTI.md › Saklanan planlar), 61 of 2381 texts. Such a text carries PLAN_PER_CALL (anywhere in it) and is
 * planned on every call, as before. PG_STATEMENT_LOG=<file> writes every distinct text with values and its first
 * values there (one JSON per line) for that measurement (server/infra/loadtest/plan-audit/); unset in production.
 */
const PREPARE = env.PG_PREPARE !== '0';
/** Marks a statement whose best plan depends on its values: it is never kept prepared (see above). */
export const PLAN_PER_CALL = '/* plan per call */';
const STATEMENT_LOG = env.PG_STATEMENT_LOG || null;
const loggedTexts = new Set();
function logStatement(text, values) {
  if (loggedTexts.has(text)) return;
  loggedTexts.add(text);
  try {
    const vals = values.map((v) => (v instanceof Date ? v.toISOString() : Buffer.isBuffer(v) ? '<buffer>' : v));
    fs.appendFileSync(STATEMENT_LOG, `${JSON.stringify({ text, values: vals, from: process.argv[1] })}\n`);
  } catch {
    // A measurement aid only: never fails a query.
  }
}
const PREPARED_TEXTS = 2000;
const PREPARED_PER_CONNECTION = 400;
const statementNames = new Map();
let seenOnce = new Set();
/** The name `text` runs under, or null while it has run only once (or the names are used up). */
export function statementName(text) {
  const known = statementNames.get(text);
  if (known) return known;
  if (!seenOnce.has(text)) {
    // Texts with values written into them would otherwise fill it forever.
    if (seenOnce.size >= 10_000) seenOnce = new Set();
    seenOnce.add(text);
    return null;
  }
  if (statementNames.size >= PREPARED_TEXTS) return null;
  seenOnce.delete(text);
  const name = `s${statementNames.size + 1}`;
  statementNames.set(text, name);
  return name;
}
class PreparingClient extends pg.Client {
  query(config, values, callback) {
    if (STATEMENT_LOG && typeof config === 'string' && Array.isArray(values) && values.length) logStatement(config, values);
    if (PREPARE && typeof config === 'string' && Array.isArray(values) && values.length && !config.includes(PLAN_PER_CALL)) {
      const name = statementName(config);
      // node-pg parses a name once per connection (connection.parsedStatements) and binds it after that.
      if (name && (this.connection.parsedStatements[name] || (this.preparedCount = (this.preparedCount ?? 0) + 1) <= PREPARED_PER_CONNECTION)) {
        return super.query({ name, text: config, values }, callback);
      }
    }
    return super.query(config, values, callback);
  }
}

/**
 * `col = ANY($n::uuid[])` for a list of ids, written `col = $n::uuid` for one; idsValue(ids) is its value. Postgres
 * plans a prepared statement whose parameter is an array as if the array held ten ids, finds that plan dearer than a
 * fresh one for the single id it gets, and so plans the statement again on every call (about 0.3–0.5 ms for a profile
 * read). Most of these reads are of one person: a profile, a card.
 */
export const anyId = (col, n, ids) => (ids.length === 1 ? `${col} = $${n}::uuid` : `${col} = ANY($${n}::uuid[])`);
export const idsValue = (ids) => (ids.length === 1 ? ids[0] : ids);

export const db = new pg.Pool({
  Client: PreparingClient,
  host: env.PGHOST ?? '127.0.0.1',
  port: Number(env.PGPORT ?? 5432),
  user: env.POSTGRES_USER,
  password: env.POSTGRES_PASSWORD,
  database: env.POSTGRES_DB,
  max: Number(env.PG_POOL ?? 10),
  // Safety net: a request that waits this long for a connection fails instead of waiting forever. A code path that
  // takes a second connection while its transaction holds one would otherwise freeze the whole API once the pool
  // is full of such requests (audit auth#1).
  connectionTimeoutMillis: PG_LIMITS.connect,
  // Sent at connect; pg leaves a 0 out, which keeps Postgres's own default (no limit).
  statement_timeout: PG_LIMITS.statement,
  idle_in_transaction_session_timeout: PG_LIMITS.idleTx,
  lock_timeout: PG_LIMITS.lock,
  // No JIT compiling: Postgres compiles a statement whose estimated cost passes jit_above_cost on every run, which
  // for this API's reads cost far more than it saved (measured Dec 2026: Anlar › Önerilen 3–5 s with it, 1.2–2.3 s
  // without; the auto-chat reads 2.1 s against 0.5 s). PG_JIT=1 leaves Postgres's own setting.
  ...(env.PG_JIT === '1' ? {} : { options: '-c jit=off' }),
});
// An idle connection dropped by Postgres (restart, failover) is replaced on the next query; without this
// listener the error would end the whole process.
db.on('error', (e) => console.error('postgres idle connection lost', e.code ?? '', e.message));
// The pool listens only while a connection is idle. One checked out (tx(), migrate(), the data copy, a sweep) and
// dropped by Postgres (restart, an idle transaction ended, a terminated backend) emits 'error' too: its queries
// fail and the pool throws it away when it comes back, but without a listener the process would end.
db.on('connect', (c) => c.on('error', (e) => console.error('postgres connection lost', e.code ?? '', e.message)));

/**
 * Inside a transaction (client `c`): lifts the pool's statement, lock and idle limits for a job that may rightly
 * run long (a migration, the money check, a data copy), until the transaction ends.
 */
export async function longJob(c) {
  await c.query("SELECT set_config('statement_timeout', '0', true), set_config('lock_timeout', '0', true), set_config('idle_in_transaction_session_timeout', '0', true)");
}

/** A request that failed on the pool's limits or a lost connection, said as "busy, try again" (index.mjs: 503). */
export function dbBusy(e) {
  if (!e || e instanceof HttpError) return false;
  // 57014 statement timeout (or a cancel), 55P03 lock timeout, 57P01 terminated, 08xxx connection lost.
  if (['57014', '55P03', '57P01', '57P02', '57P03'].includes(e.code) || /^08/.test(e.code ?? '')) return true;
  // Postgres not reachable at all (stopped, restarting): new connections are refused or reset (DR drill, Dec 2026:
  // these answered 500 'Sunucu hatası' while the database was down).
  if (['ECONNREFUSED', 'ECONNRESET', 'EPIPE', 'ETIMEDOUT', 'EAI_AGAIN'].includes(e.code)) return true;
  return /timeout exceeded when trying to connect|Connection terminated|the database system is (starting up|shutting down)/i.test(e.message ?? '');
}
export const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
/** Constant-time equality of two strings, compared as UTF-8 bytes (a non-ASCII input is just unequal, never a throw). */
export function same(a, b) {
  const x = Buffer.from(String(a ?? ''), 'utf8');
  const y = Buffer.from(String(b ?? ''), 'utf8');
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// --- Migrations: every .sql file in ./migrations once, in name order ----------------------------------------
export async function migrate() {
  await db.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
  const dir = path.join(import.meta.dirname, 'migrations');
  for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    const done = await db.query('SELECT 1 FROM schema_migrations WHERE name = $1', [name]);
    if (done.rowCount) continue;
    const c = await db.connect();
    try {
      await c.query('BEGIN');
      // An index on a big table may take minutes: no statement limit for a migration.
      await longJob(c);
      await c.query(fs.readFileSync(path.join(dir, name), 'utf8'));
      await c.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
      await c.query('COMMIT');
      console.log(`migration ${name} applied`);
    } catch (e) {
      await c.query('ROLLBACK');
      throw e;
    } finally {
      c.release();
    }
  }
}

// --- Errors and transactions -------------------------------------------------------------------------------
export class HttpError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/** A route's answer sent as plain text instead of JSON (Meta's webhook handshake wants the bare challenge). */
export class RawText {
  constructor(text) {
    this.text = String(text);
  }
}

/**
 * A route's JSON answer already written out as Buffers (stored file addresses already made this server's: filesOut),
 * for one too big to build as one string (my-data.mjs, the data copy): the Buffers live outside the JavaScript heap.
 */
export class JsonParts {
  constructor(parts) {
    this.parts = parts;
    this.length = parts.reduce((n, b) => n + b.length, 0);
  }
}

/** Work queued by afterCommit, per connection inside tx: run once COMMIT returns, dropped on ROLLBACK. */
const commitHooks = new WeakMap();
/**
 * Runs `fn` once the transaction on `c` has committed (tx), never if it rolls back: telling a phone of a change only
 * when the change is on record (live-line.mjs lineWallet). Outside tx (no transaction of ours on `c`) it runs at once,
 * after the current call. `fn` may be async; its failure is only logged.
 */
export function afterCommit(c, fn) {
  const run = () => Promise.resolve().then(fn).catch((e) => console.error('after commit', e?.message ?? e));
  const hooks = commitHooks.get(c);
  if (hooks) hooks.push(run);
  else queueMicrotask(run);
}

export async function tx(fn) {
  const c = await db.connect();
  // A connection whose ROLLBACK failed (lost, or left in a broken state) is thrown away, not given to the next request.
  let broken;
  const hooks = [];
  commitHooks.set(c, hooks);
  try {
    await c.query('BEGIN');
    const out = await fn(c);
    await c.query('COMMIT');
    commitHooks.delete(c);
    for (const run of hooks) run();
    return out;
  } catch (e) {
    commitHooks.delete(c);
    // The request's own error is what it answers, not a failed ROLLBACK's on a connection already lost.
    await c.query('ROLLBACK').catch((r) => (broken = r));
    // Work that must stay although the transaction is undone (a refusal on record, agency-lib refusal), done on
    // this connection now that its locks are gone: never on a second pool connection taken inside the transaction.
    if (!broken && typeof e?.afterRollback === 'function') await e.afterRollback(c).catch((err) => console.error('after rollback', err.message));
    throw e;
  } finally {
    c.release(broken);
  }
}

// --- Users -------------------------------------------------------------------------------------------------
/** The signed-in user's own view: balances included. */
export const selfUser = (u) => ({
  id: u.id,
  name: u.name,
  coins: Number(u.coins),
  diamonds: Number(u.diamonds),
  createdAt: u.created_at,
  ...profileOf(u),
  // My own gender even when I hide it from others ("Gizli", profiles.mjs).
  gender: u.gender ?? null,
  genderHidden: !!u.gender_hidden,
  // Kadın yüz doğrulaması (woman-rule.mjs): whether my face check showed a woman, and the day it becomes needed.
  womanVerified: !!u.woman_verified_at,
  womanVerifyFrom: womanDay(),
  role: u.role,
  // Mesaj izni (dm-right.mjs): the app's own filter lets my phone number through in private messages.
  messageRight: !!u.message_right_at,
  phone: u.phone ?? null,
  svipXp: Number(u.svip_xp ?? 0),
  // Abonelik's end while it runs (vip.mjs), else null.
  vipSubUntil: subUntil(u),
});
/** When the person's VIP subscription ends (ISO), or null when it isn't running now (users.vip_sub_until, vip.mjs). */
export function subUntil(u, now = Date.now()) {
  const t = u?.vip_sub_until ? new Date(u.vip_sub_until).getTime() : NaN;
  return t > now ? new Date(t).toISOString() : null;
}
/** Whether the person's VIP subscription runs now: Profiline bakanlar, Seviyeleri gizle. */
export const subActive = (u, now = Date.now()) => subUntil(u, now) !== null;
/**
 * A person's own number (users.public_no, 082; public-no.mjs): the ID their profile shows, and their room's. A string:
 * it is shown and copied, never counted. null for a row read without it.
 */
export const publicNoOf = (u) => (u?.public_no === null || u?.public_no === undefined ? null : String(u.public_no));
/** What anyone may see about a person: never balances, birth date or role, nor a gender they chose to hide. */
export const profileOf = (u) => ({
  publicNo: publicNoOf(u),
  username: u.username ?? null,
  gender: shownGender(u),
  age: u.birth_date ? ageOf(u.birth_date) : null,
  city: u.city ?? null,
  bio: u.bio ?? '',
  interests: u.interests ?? [],
  avatarUrl: u.avatar_url ?? null,
  // Hareketli profil fotoğrafı (Rütbe, rank-media.mjs): while the right applies (the server keeps avatar_anim_until at
  // the end of their Rütbe then, NULL otherwise); null for a row read without it. An added field: older apps show
  // avatarUrl, the still photo, which it never replaces.
  avatarAnimUrl: u.avatar_anim_url && (u.avatar_anim_until === Infinity || (u.avatar_anim_until && new Date(u.avatar_anim_until).getTime() > Date.now())) ? u.avatar_anim_url : null,
  // Kapak resmi (261): the wide picture at the top of the profile; null when none is set (the app shows the profile
  // photo there). An added field: older apps read none and keep showing the photo.
  coverUrl: u.cover_url ?? null,
  // The blue badge: the face was verified against this very profile photo (verify.mjs); it drops when the photo
  // changes. False for a row read without verified_avatar.
  verified: !!u.verified_avatar && u.verified_avatar === u.avatar_url,
});
/**
 * The age on Türkiye's calendar (UTC+3 all year), like the app's ageFrom and every other day the app keeps: an 18th
 * birthday starts at 00:00 there. On this UTC clock it started at 03:00, and the app's date picker passed a date that
 * PATCH /api/me then refused with the 18+ error.
 */
export const ageOf = (birth, now = new Date()) => {
  const b = new Date(birth);
  const t = new Date(+now + 3 * 3_600_000);
  let a = t.getUTCFullYear() - b.getUTCFullYear();
  if (t.getUTCMonth() < b.getUTCMonth() || (t.getUTCMonth() === b.getUTCMonth() && t.getUTCDate() < b.getUTCDate())) a -= 1;
  return a;
};

/**
 * The session's user. Deleted accounts have no sessions left. An account ban, or a device ban on the device the
 * session was opened on, refuses every call (403 with the ban for the ban screen, sanctions.mjs). An appeal
 * session (scope 'appeal', given to a banned person at sign-in) only works where `appeal` is set: reading
 * their sanctions and sending an appeal; once the ban is over it is refused, so the app signs in again.
 * Inside a transaction pass its client as `q`: a second pool connection taken there can wait forever once the pool
 * is full of such requests, and then every request of the API waits (audit auth#1).
 */
export async function auth(req, { appeal = false, q = db } = {}) {
  // Finance Control's server on a route it may call (panel.mjs; index.mjs checked the key, the way in and the route):
  // its account, as an admin, named for the panel user.
  if (req.panelActor) return req.panelActor;
  const m = /^Bearer ([A-Za-z0-9_-]{20,})$/.exec(req.headers.authorization ?? '');
  if (!m) throw new HttpError(401, 'Giriş gerekli');
  const hash = sha(m[1]);
  const r = await q.query(
    'SELECT u.*, s.created_at AS session_created, s.last_seen_at AS session_seen, s.device_id AS session_device, s.scope AS session_scope, s.by_password AS session_by_password FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1 AND s.expires_at > now() AND u.deleted_at IS NULL',
    [hash],
  );
  if (!r.rowCount) {
    // Tek cihaz (single-device.mjs): a sign-in on another phone ended this session; the app says so.
    const gone = await q.query('SELECT 1 FROM sessions WHERE token_hash = $1 AND replaced_at IS NOT NULL', [hash]);
    if (gone.rowCount) throw Object.assign(new HttpError(401, 'Hesabına başka bir cihazdan giriş yapıldı'), { extra: { code: 'signed_in_elsewhere' } });
    throw new HttpError(401, 'Oturum geçersiz veya süresi dolmuş');
  }
  const u = r.rows[0];
  u.session_hash = hash;
  // "Last used" for the device list; written at most every 5 minutes per session.
  if (Date.now() - new Date(u.session_seen).getTime() > 5 * 60_000) db.query('UPDATE sessions SET last_seen_at = now() WHERE token_hash = $1', [hash]).catch(() => {});
  const ban = await liveBan(q, u.id, u.session_device ? [u.session_device] : []);
  if (appeal) {
    // A web store session (scope 'store', web-store-routes.mjs) is for the store only, never the app's routes.
    if (u.session_scope !== 'full' && u.session_scope !== 'appeal') throw new HttpError(401, 'Oturum geçersiz veya süresi dolmuş');
    u.ban = ban;
    if (u.session_scope === 'appeal' && !ban) throw new HttpError(401, 'Erişim yeniden açıldı, tekrar giriş yap');
    return u;
  }
  if (ban) throw bannedError(ban);
  if (u.session_scope !== 'full') throw new HttpError(401, 'Oturum geçersiz veya süresi dolmuş');
  return u;
}

/** SQL: `u`'s account can still be signed in to: it is live, or waits to be erased (account-wait.mjs). */
export const canSignIn = (u) => `(${u}.deleted_at IS NULL OR ${u}.erase_at IS NOT NULL)`;

/**
 * SQL: `u` left the sign-up at its form. The account is opened at the sign-in, and the app asks gender and birth date
 * together right after; nobody goes on without them. Such a person is no member yet: in no count and no list, and
 * erased after a day (signup-unfinished.mjs).
 */
export const unfinishedSql = (u) => `(${u}.role = 'user' AND ${u}.gender IS NULL AND ${u}.birth_date IS NULL)`;

export const SESSION_DAYS = 30;
export const STORE_SESSION_DAYS = 7;

/**
 * Opens a session for `userId` and returns its token (the server keeps only the hash). `deviceId`: the
 * device_registry row it was opened on. scope 'appeal': one day, sanctions and appeals only. scope 'store': the
 * web store's sign-in (web-store-routes.mjs), 7 days, refused by every app route (auth above). `byPassword`: opened with
 * the password alone (auth.mjs assertRecentSignIn).
 */
export async function newSession(userId, device = '', { deviceId = null, scope = 'full', byPassword = false } = {}) {
  const token = crypto.randomBytes(32).toString('base64url');
  const label = typeof device === 'string' ? device.trim().slice(0, 60) : '';
  const days = scope === 'appeal' || scope === 'restore' ? 1 : scope === 'store' ? STORE_SESSION_DAYS : SESSION_DAYS;
  await db.query(`INSERT INTO sessions (token_hash, user_id, expires_at, device, device_id, scope, by_password) VALUES ($1, $2, now() + interval '${days} days', $3, $4, $5, $6)`, [
    sha(token),
    userId,
    label,
    deviceId,
    scope,
    byPassword,
  ]);
  return token;
}

// --- Sanctions: what every request needs (the rest is sanctions.mjs, docs/YAPTIRIM.md) -----------------------
/** A sanction that is on right now, by the server's clock: approved, started, not lifted, not run out. */
export const LIVE_SANCTION = "s.status = 'active' AND s.start_at <= now() AND (s.expires_at IS NULL OR s.expires_at > now())";
export const SANCTION_SELECT = `SELECT s.*, r.title AS reason_title, m.include_dm, m.include_calls, d.device_registry_id
  FROM user_sanctions s JOIN sanction_reasons r ON r.code = s.reason_code
  LEFT JOIN user_mute_records m ON m.sanction_id = s.id LEFT JOIN device_bans d ON d.sanction_id = s.id`;

/**
 * The ban that keeps this account or one of these devices out right now (a lifetime one first), or null. auth() asks
 * on every request, so it is two lookups, each on its own index: one OR across the account and the device join could
 * use neither and read every sanction row ever given (none is deleted, an ended mute stays 'active'): about 600 pages
 * and 6 ms a call at 208k rows (Dec 2026), against 5 to 12 pages now (test/live-ban.test.mjs).
 */
export async function liveBan(q, uid, deviceIds = []) {
  const r = await q.query(
    `(${SANCTION_SELECT} WHERE ${LIVE_SANCTION} AND s.sanction_type = 'account_ban' AND s.user_id = $1)
     UNION ALL
     (${SANCTION_SELECT} WHERE ${LIVE_SANCTION} AND s.sanction_type = 'device_ban' AND d.device_registry_id = ANY($2::bigint[]))
     ORDER BY is_permanent DESC, expires_at DESC NULLS FIRST, id DESC LIMIT 1`,
    [uid, deviceIds],
  );
  return r.rows[0] ?? null;
}

export const SANCTION_LABEL = {
  mute_room_text: 'Oda içi yazılı susturma',
  mute_room_voice: 'Oda içi mikrofon susturma',
  mute_global_text: 'Genel yazılı susturma',
  mute_global_voice: 'Genel sesli iletişim susturma',
  mute_all: 'Tüm iletişim susturması',
  account_ban: 'Hesap banı',
  device_ban: 'Cihaz banı',
};
const APPLIED_BY = { room_admin: 'Oda yöneticisi', room_owner: 'Oda sahibi', moderator: 'Platform moderatörü', admin: 'Platform yönetimi', system: 'Otomatik sistem' };

/** What the sanctioned person may see: what is restricted, why, from when to when, by which role. Never notes or how a device was recognised. */
export function sanctionView(s) {
  const restricts = {
    mute_room_text: ['room_text'],
    mute_room_voice: ['room_voice'],
    mute_global_text: ['room_text', ...(s.include_dm ? ['dm'] : [])],
    mute_global_voice: ['room_voice', ...(s.include_calls ? ['call'] : [])],
    mute_all: ['room_text', 'room_voice', 'dm', 'call'],
    account_ban: ['account'],
    device_ban: ['device'],
  }[s.sanction_type];
  return {
    id: Number(s.id),
    type: s.sanction_type,
    label: SANCTION_LABEL[s.sanction_type],
    restricts,
    roomId: s.room_id ?? null,
    reasonCode: s.reason_code,
    reason: s.reason_title,
    reasonText: s.reason_description,
    startAt: s.start_at,
    endAt: s.expires_at,
    permanent: s.is_permanent,
    appliedBy: APPLIED_BY[s.created_role] ?? 'Platform yönetimi',
    status: s.status,
  };
}

/** 403 for a banned account or device; the body carries the ban (and `extra`, e.g. an appeal session). */
export function bannedError(s, extra = {}) {
  const device = s.sanction_type === 'device_ban';
  const msg = device ? 'Bu cihazın SimilarClub erişimi kapatıldı' : 'Hesabının erişimi kapatıldı';
  return Object.assign(new HttpError(403, msg), { extra: { code: device ? 'device_banned' : 'account_banned', sanction: sanctionView(s), serverNow: new Date().toISOString(), ...extra } });
}

/**
 * True when either of the two has blocked the other. Inside a transaction pass its client as `q`: a second pool
 * connection taken while the transaction holds row locks can wait forever once the pool is full of requests
 * waiting on those locks.
 */
export async function blockedBetween(a, b, q = db) {
  const r = await q.query('SELECT 1 FROM blocks WHERE (blocker = $1 AND blocked = $2) OR (blocker = $2 AND blocked = $1)', [a, b]);
  return r.rowCount > 0;
}

// --- Wallet ------------------------------------------------------------------------------------------------
const COLUMN = { coin: 'coins', diamond: 'diamonds', game: 'game_coins' };

/**
 * Changes one balance and writes its ledger row. The CHECK on users refuses an overdraft (23514). `channel`
 * (where the coins came from, wallet.mjs CHANNELS), `actor` (who did it, when not the account itself) and
 * `detail` (lots, purchase, transfer, gift…) are kept with the row. Coins go through wallet.mjs creditCoins /
 * spendCoins, which keep the lots in step.
 */
export async function move(c, userId, currency, amount, reason, ref, counterparty = null, { channel = null, actor = null, detail = {} } = {}) {
  const col = COLUMN[currency];
  let balance;
  try {
    const r = await c.query(`UPDATE users SET ${col} = ${col} + $2 WHERE id = $1 RETURNING ${col} AS b`, [userId, amount]);
    balance = r.rows[0].b;
  } catch (e) {
    if (e.code === '23514') throw new HttpError(409, 'Bakiye yetersiz');
    throw e;
  }
  await c.query('INSERT INTO ledger (user_id, currency, amount, balance, reason, ref, counterparty, channel, actor, detail) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)', [
    userId,
    currency,
    amount,
    balance,
    reason,
    ref,
    counterparty,
    channel,
    actor,
    JSON.stringify(detail),
  ]);
}

/**
 * Inside a wallet change, once the account row is locked: a ref already in the ledger means a copy of this
 * request got there first, so once() answers it as a replay instead of a false "not enough".
 */
export async function claimRef(c, userId, currency, ref) {
  const r = await c.query('SELECT 1 FROM ledger WHERE user_id = $1 AND currency = $2 AND ref = $3', [userId, currency, ref]);
  if (r.rowCount) throw Object.assign(new Error('replay'), { code: '23505' });
}

/**
 * A unique conflict is a replay only when it is this request's own ref: claimRef's error (no constraint) or a
 * unique index with a column named `ref` (the ledger's (user, currency, ref), entitlements' (user, ref),
 * gift_events…). Any other unique index (a special ID someone else just took, agency_payouts.payment_ref, whose
 * name also ends in _ref_key) is a real conflict, never a false success. Looked up once per index name.
 */
const refIndex = new Map();
async function isReplay(e) {
  if (!e.constraint) return true;
  if (!refIndex.has(e.constraint)) {
    const r = await db.query(
      `SELECT 1 FROM pg_index x JOIN pg_class i ON i.oid = x.indexrelid
         JOIN pg_attribute a ON a.attrelid = x.indrelid AND a.attnum = ANY(x.indkey)
        WHERE i.relname = $1 AND x.indisunique AND a.attname = 'ref'`,
      [e.constraint],
    );
    refIndex.set(e.constraint, r.rowCount > 0);
  }
  return refIndex.get(e.constraint);
}

/** Runs a wallet change once per ref: a repeated ref returns the current state with replay = true. */
export async function once(userId, currency, ref, fn) {
  if (!REF.test(ref ?? '')) throw new HttpError(400, 'Geçersiz istek kimliği');
  const seen = async () => (await db.query('SELECT 1 FROM ledger WHERE user_id = $1 AND currency = $2 AND ref = $3', [userId, currency, ref])).rowCount > 0;
  let replay = await seen();
  if (!replay) {
    try {
      await tx(fn);
    } catch (e) {
      // Two copies of the same request at once: the second hits the unique (user, currency, ref).
      if (e.code !== '23505') throw e;
      if (!(await isReplay(e))) throw new HttpError(409, 'İşlem çakıştı, tekrar dene');
      replay = true;
    }
  }
  const u = await db.query('SELECT * FROM users WHERE id = $1', [userId]);
  return { user: selfUser(u.rows[0]), replay };
}

// --- Rate limits: fixed one-minute windows in memory (one API process) ---------------------------------------
const hits = new Map();
setInterval(() => hits.clear(), 60_000).unref();

/** Counts one hit for `key`; false once it is past `max` in the current minute. */
export function allow(key, max) {
  const n = (hits.get(key) ?? 0) + 1;
  hits.set(key, n);
  return n <= max;
}

/** Counts one hit for `key`; past `max` in the current minute it answers 429 with `message`. */
export function limit(key, max, message = 'Çok fazla istek, biraz bekle') {
  if (!allow(key, max)) throw new HttpError(429, message);
}

// --- Input -------------------------------------------------------------------------------------------------
/** The caller's address: Caddy replaces X-Forwarded-For with the real client address, so its first entry can be trusted. */
export const clientIp = (req) => String(req.headers['x-forwarded-for'] ?? req.socket?.remoteAddress ?? '').split(',')[0].trim().slice(0, 64);

export const REF = /^[A-Za-z0-9_-]{8,64}$/;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The request body as a string, at most `max` bytes. */
export async function readRaw(req, max = 10_000) {
  let size = 0;
  const chunks = [];
  for await (const ch of req) {
    size += ch.length;
    if (size > max) throw new HttpError(413, 'İstek çok büyük');
    chunks.push(ch);
  }
  return Buffer.concat(chunks).toString('utf8');
}

// --- File addresses ---------------------------------------------------------------------------------------
// A stored file keeps one address in the database: the storage's own public address (S3_PUBLIC_URL/<key>). Phones
// never get that one: the storage's public host (Cloudflare's r2.dev) can't be reached from some networks (Turkish
// providers block it; Cloudflare doesn't mean it for production either). Everything that goes out to a phone names
// the file at this server instead (<this server>/api/media/f/<key>, sent by media.mjs sendFile), and an address a
// phone sends back is read as the stored one. Each happens in one place: filesOut on every answer (index.mjs send)
// and on a room's metadata (rooms.mjs), filesIn on every body (readJson). This server's address is PUBLIC_URL, else
// https://DOMAIN (.env, as Caddy has it); with neither (most tests), addresses go out as they are stored.
export const FILE_PATH = '/api/media/f/';
const noSlash = (v) => String(v ?? '').trim().replace(/\/+$/, '');
/** Where stored files are kept (ends in "/"), or '' when the storage has no real address. */
const storedFiles = () => {
  const base = noSlash(env.S3_PUBLIC_URL);
  return /^https?:\/\/[^/\s"\\]+/.test(base) ? `${base}/` : '';
};
/** This server's address as phones know it (no slash at the end), or '' when it isn't known. */
export const ownUrl = () => noSlash(env.PUBLIC_URL) || (noSlash(env.DOMAIN) ? `https://${noSlash(env.DOMAIN)}` : '');
/** Where phones open stored files (ends in "/"), or '' when this server's address isn't known. */
export const servedFiles = () => {
  const own = ownUrl();
  return own ? `${own}${FILE_PATH}` : '';
};
/** JSON text on its way to a phone: stored file addresses become this server's. */
export function filesOut(text) {
  const from = storedFiles();
  const to = servedFiles();
  return from && to && text.includes(from) ? text.replaceAll(from, to) : text;
}
/** JSON text from a phone: this server's file addresses become the stored ones. */
export function filesIn(text) {
  const from = servedFiles();
  const to = storedFiles();
  return from && to && text.includes(from) ? text.replaceAll(from, to) : text;
}

export async function readJson(req, max) {
  const raw = filesIn(await readRaw(req, max));
  let v;
  try {
    v = raw ? JSON.parse(raw) : {};
  } catch {
    throw new HttpError(400, 'Geçersiz JSON');
  }
  // Handlers read fields off the body: null, an array or a bare value is a bad request, not a crash.
  if (v === null || typeof v !== 'object' || Array.isArray(v)) throw new HttpError(400, 'Geçersiz istek');
  return v;
}
export const int = (v, min, max) => (Number.isSafeInteger(v) && v >= min && v <= max ? v : null);
/** A user id from input, or a 400 with `what` in the message. */
export const userId = (v, what = 'kullanıcı') => {
  if (typeof v !== 'string' || !UUID.test(v)) throw new HttpError(400, `Geçersiz ${what}`);
  return v;
};
/** Trimmed text of `min`–`max` characters, or a 400 naming the field. */
export const text = (v, min, max, field) => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (s.length < min || s.length > max) throw new HttpError(400, `${field} ${min}–${max} karakter olmalı`);
  return s;
};

// --- Contact filter: no phone numbers, IBANs, e-mails, links or social media accounts (contact-filter.mjs) ---
// Refused, never masked. Each refusal is counted for moderators (who, which kind, where, when; 017_contact_refusals.sql)
// with the refused text, its first REFUSAL_TEXT characters, and the room for a room's chat (251_refusal_text.sql;
// never logged). Too many in an hour mute the person's messages for a while, the refusals copied onto the mute as its
// evidence (sanctions.mjs contactStrike, AUTO_MUTE_*). Rows, texts included, go after REFUSAL_DAYS.
const REFUSAL_DAYS = 180;
export const REFUSAL_TEXT = 500;
/** The part of a refused text kept (countRefusal): trimmed, at most REFUSAL_TEXT characters, null when empty. */
export const refusalExcerpt = (v) => {
  const s = typeof v === 'string' ? v.trim() : '';
  return s ? Array.from(s).slice(0, REFUSAL_TEXT).join('').trim() || null : null;
};
const REFUSALS_PER_MINUTE = 20;
let refusalsPrunedAt = 0;

/**
 * Counts one refusal (at most 20 a minute per person are written; the rest still count for the automatic mute,
 * sanctions.mjs keeps their times in memory) with the refused `text` (refusalExcerpt) and, for a room's chat, the
 * `room` id, and applies the automatic mute rule. `to`: whom a direct message was written to, for the rival app warning. Answers
 * what the person is told: { strikesLeft, muteMinutes } near the limit, { muted, until, sanction, serverNow } when
 * this refusal started the mute, else {}. Never fails the request, and waits for the rule at most 2 seconds.
 */
export async function countRefusal(uid, category, place, { text: said, room, to } = {}) {
  const written = allow(`contact-refusal:${uid}`, REFUSALS_PER_MINUTE);
  if (written) {
    rivalNamed({ sender: uid, text: said, place, room, to, refused: true });
    try {
      await db.query('INSERT INTO contact_refusals (user_id, category, place, excerpt, room_id) VALUES ($1, $2, $3, $4, $5)', [
        uid,
        category,
        place,
        refusalExcerpt(said),
        typeof room === 'string' && UUID.test(room) ? room : null,
      ]);
      if (Date.now() - refusalsPrunedAt > 3_600_000) {
        refusalsPrunedAt = Date.now();
        await db.query(`DELETE FROM contact_refusals WHERE created_at < now() - interval '${REFUSAL_DAYS} days'`);
      }
    } catch (e) {
      console.error('contact refusal count', e.message);
    }
  }
  // Imported here, not at the top: sanctions.mjs imports this file. An "@name" in a room's chat is refused and
  // written, but never counts toward the mute (sanctions.mjs isStrike): no warning, no mute.
  const rule = import('./sanctions.mjs')
    .then((m) => (m.isStrike(category, place) ? m.contactStrike(uid, !written) : {}))
    .catch((e) => (console.error('contact auto mute', e.message), {}));
  let timer;
  const late = new Promise((done) => (timer = setTimeout(done, 2000, {})));
  return Promise.race([rule, late]).finally(() => clearTimeout(timer));
}

/** Another app's name in a text: staff get a warning (ad-reports.mjs rivalAlert). Never waited for, never fails anything. */
export const rivalNamed = (x) => void import('./ad-reports.mjs').then((m) => m.rivalAlert(x)).catch((e) => console.error('rival alert', e.message));

/** The refusal the app shows: 400 { error, code: 'contact_blocked', category, field?, strikesLeft?, muted? … } (countRefusal). */
export const contactError = (category, field, strike = {}) =>
  Object.assign(new HttpError(400, CONTACT_MESSAGE), { extra: { code: 'contact_blocked', category, ...(field ? { field } : {}), ...strike } });

/**
 * Places where swearing passes: a reason or an appeal may quote what was said ("… diye küfretti"), and a song keeps
 * its own title. app/src/lib/swear-filter.ts has no such list: the app leaves these to the server.
 */
const SWEAR_PLACES = new Set(['room.mute', 'room.music', 'family.kick', 'family.mute', 'family.challenge', 'family.appeal', 'agency.leave']);

/**
 * Refuses `s` when it shares contact details, counting it for `user` at `place` (e.g. 'profile.bio'), or when it
 * swears (swear-filter.mjs; owners, 20 Dec 2026: 400 text_blocked, not counted and never a mute);
 * `field` is the request's key, for the app to point at the input. Returns `s`.
 */
export async function assertClean(s, user, place, field, opts) {
  if (!s) return s;
  const r = checkText(s, undefined, opts);
  if (r.ok) {
    if (SWEAR_PLACES.has(place) || checkSwear(s)) {
      // A name only the owners' list knows passes here. A direct message is read once it is sent (messages.mjs).
      if (place !== 'dm') rivalNamed({ sender: user.id, text: s, place });
      return s;
    }
    throw Object.assign(new HttpError(400, SWEAR_MESSAGE), { extra: { code: 'text_blocked', category: 'swear', ...(field ? { field } : {}) } });
  }
  throw contactError(r.category, field, await countRefusal(user.id, r.category, place, { text: s, to: opts?.to }));
}

/** text() for what other people read: trimmed, `min`–`max` characters, and no contact details. */
export const publicText = (v, min, max, label, user, place, field, opts) => assertClean(text(v, min, max, label), user, place, field, opts);
