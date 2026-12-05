#!/usr/bin/env node
// measure.mjs: for every SQL text the API ran with values (statements.jsonl), compare Postgres's custom plan with
// its generic plan on a (skewed) database, for the captured values and for hot ids, and say which statements get
// much slower on the generic plan and whether plan_cache_mode = auto would actually land on it.
// Usage, output fields and known limits: measure-README.md next to this file.
//
// Nothing is left behind in the database: every run is EXPLAIN ANALYZE inside a SAVEPOINT that is rolled back,
// the transaction is rolled back, the prepared statements are deallocated. Sequences (nextval) do advance.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
// pg from the API's own dependencies (cd server/api && npm ci first).
import pg from '../../../api/node_modules/pg/lib/index.js';
import pgUtils from '../../../api/node_modules/pg/lib/utils.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DAY = 86_400_000;
/** Captured timestamps this close to the capture time are moved by (now - capture time); others are kept. */
const TS_WINDOW = 400 * DAY;
/** Texts never run (they act outside the transaction that is rolled back). */
const UNSAFE = /\b(pg_terminate_backend|pg_cancel_backend|pg_reload_conf|pg_rotate_logfile|pg_stat_reset\w*|pg_sleep\w*|dblink\w*|lo_import|lo_export|pg_file_write|pg_promote|pg_switch_wal|pg_create_restore_point|pg_advisory_lock|pg_advisory_lock_shared)\s*\(/i;

// ---- options ------------------------------------------------------------------------------------------------
const HELP = `node measure.mjs [options]
  --db <name>            database (default skew)            --host / --port / --user / --password (127.0.0.1:5433 postgres ci)
  --statements <file>    captured texts (default statements.jsonl next to this script)
  --hot <file>           hot and cold ids (default hot.json next to this script)
  --out <file>           one JSON line per statement (default measure-out.jsonl next to this script)
  --summary <file>       ranked summary text (default <out>.summary.txt; also <out>.summary.json)
  --limit <n>            first n distinct texts (after --only / --id)
  --sample <n>           n texts spread over the capture (the same n every time), to estimate a full run
  --only <substring>     only texts containing it (repeatable: any of them)
  --id <id>              only the statement with this id (from the out file; repeatable)
  --lists <a,b,...>      hot lists to use (default: every list in hot.json not named cold*)
  --workers <n>          parallel connections (default 4)
  --cap <n>              hot value sets per statement (default 12)
  --reps <n>             runs per plan per value set, median kept (default 3)
  --timeout <4s>         statement_timeout of one run      --budget <60s>  time for one statement (later sets skipped)
  --min-ratio <3> --min-ms <2>   generic slower than custom by both to be flagged
  --captured-at <iso>    when statements.jsonl was captured (default: its modification time)
  --resume               keep statements already in --out, measure the rest, append
  --summary-only         no measuring: summary of --out (with the thresholds given)
  --src <dir>            API sources, to say where a flagged text comes from (default wt/server/api)
  --quiet                no progress lines`;

let a;
try {
  ({ values: a } = parseArgs({
    options: {
      db: { type: 'string', default: 'skew' },
      host: { type: 'string', default: '127.0.0.1' },
      port: { type: 'string', default: '5433' },
      user: { type: 'string', default: 'postgres' },
      password: { type: 'string', default: process.env.PGPASSWORD ?? 'ci' },
      statements: { type: 'string', default: path.join(HERE, 'statements.jsonl') },
      hot: { type: 'string', default: path.join(HERE, 'hot.json') },
      out: { type: 'string', default: path.join(HERE, 'measure-out.jsonl') },
      summary: { type: 'string' },
      limit: { type: 'string' },
      sample: { type: 'string' },
      only: { type: 'string', multiple: true },
      id: { type: 'string', multiple: true },
      lists: { type: 'string' },
      workers: { type: 'string', default: '4' },
      cap: { type: 'string', default: '12' },
      reps: { type: 'string', default: '3' },
      timeout: { type: 'string', default: '4s' },
      budget: { type: 'string', default: '60s' },
      'min-ratio': { type: 'string', default: '3' },
      'min-ms': { type: 'string', default: '2' },
      'captured-at': { type: 'string' },
      resume: { type: 'boolean', default: false },
      'summary-only': { type: 'boolean', default: false },
      src: { type: 'string', default: path.join(HERE, 'wt', 'server', 'api') },
      quiet: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
    strict: true,
  }));
} catch (e) {
  console.error(e.message + '\n\n' + HELP);
  process.exit(2);
}
if (a.help) {
  console.log(HELP);
  process.exit(0);
}

/** '4s', '4000ms', '4000', '1m' → milliseconds. */
function msArg(v, name) {
  const m = /^(\d+(?:\.\d+)?)\s*(ms|s|m)?$/.exec(String(v).trim());
  if (!m) fail(`--${name}: not a duration: ${v}`);
  return Math.round(Number(m[1]) * ({ ms: 1, s: 1000, m: 60_000 }[m[2] ?? 'ms'] ?? 1));
}
function intArg(v, name, min = 0) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min) fail(`--${name}: expected a whole number ≥ ${min}, got ${v}`);
  return n;
}
function fail(msg) {
  console.error(`measure.mjs: ${msg}`);
  process.exit(2);
}

const O = {
  db: a.db,
  host: a.host,
  port: intArg(a.port, 'port', 1),
  user: a.user,
  password: a.password,
  statements: a.statements,
  hot: a.hot,
  out: a.out,
  summary: a.summary ?? a.out.replace(/\.jsonl?$/, '') + '.summary.txt',
  limit: a.limit === undefined ? Infinity : intArg(a.limit, 'limit', 1),
  sample: a.sample === undefined ? null : intArg(a.sample, 'sample', 1),
  only: a.only ?? [],
  ids: a.id ?? [],
  lists: a.lists ? a.lists.split(',').map((s) => s.trim()).filter(Boolean) : null,
  workers: intArg(a.workers, 'workers', 1),
  cap: intArg(a.cap, 'cap', 0),
  reps: intArg(a.reps, 'reps', 1),
  timeoutMs: msArg(a.timeout, 'timeout'),
  budgetMs: msArg(a.budget, 'budget'),
  lockMs: 1000,
  minRatio: Number(a['min-ratio']),
  minMs: Number(a['min-ms']),
  capturedAt: a['captured-at'] ? Date.parse(a['captured-at']) : null,
  resume: a.resume,
  summaryOnly: a['summary-only'],
  src: a.src,
  quiet: a.quiet,
};
if (!(O.minRatio > 0) || !(O.minMs >= 0)) fail('--min-ratio / --min-ms must be numbers');
if (O.timeoutMs < 100) fail('--timeout: at least 100 ms (0 would mean no limit)');
if (a['captured-at'] && Number.isNaN(O.capturedAt)) fail(`--captured-at: not a time: ${a['captured-at']}`);
// Port 5432 is where other agents' test runs live; this audit's cluster is 5433.
if (O.port === 5432) fail('port 5432 is not for this audit (other test runs use it); the audit cluster is on 5433');

const log = (...m) => {
  if (!O.quiet) console.error(...m);
};

// ---- small helpers --------------------------------------------------------------------------------------------
const sha = (s) => crypto.createHash('sha1').update(s).digest('hex');
const round = (x, d = 3) => (x == null || !Number.isFinite(x) ? x : Math.round(x * 10 ** d) / 10 ** d);
function median(xs) {
  const s = [...xs].sort((p, q) => p - q);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
const mean = (xs) => xs.reduce((p, q) => p + q, 0) / xs.length;
const oneLine = (t, n = 160) => {
  const s = t.replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
};
/** A captured or used value, short enough for the out file. */
function shortValue(v) {
  if (typeof v === 'string') return v.length > 120 ? v.slice(0, 119) + '…' : v;
  if (Array.isArray(v)) return v.length > 12 ? [...v.slice(0, 12).map(shortValue), `…${v.length - 12} more`] : v.map(shortValue);
  if (v && typeof v === 'object') {
    const s = JSON.stringify(v);
    return s.length > 160 ? s.slice(0, 159) + '…' : v;
  }
  return v;
}
function errInfo(e) {
  return { code: e?.code ?? null, message: String(e?.message ?? e).slice(0, 300), ...(e?.during ? { during: e.during } : {}) };
}
/** A lost or unusable connection (as opposed to an error of the statement being measured). */
function isConnErr(e) {
  if (!e) return false;
  const code = String(e.code ?? '');
  if (['57P01', '57P02', '57P03', '53300'].includes(code) || /^08/.test(code)) return true;
  if (['ECONNRESET', 'EPIPE', 'ECONNREFUSED', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENOTCONN'].includes(code)) return true;
  if (e.severity) return false; // any other error Postgres sent: the statement's, not the connection's
  return /Connection terminated|connection error|not queryable|Query read timeout|Connection is closed|socket hang up|write after end/i.test(
    String(e.message ?? ''),
  );
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fmtMs = (ms) => (ms == null ? '—' : ms >= 100 ? ms.toFixed(0) : ms >= 10 ? ms.toFixed(1) : ms.toFixed(2));
const fmtDur = (ms) => {
  const s = Math.round(ms / 1000);
  return s >= 3600 ? `${Math.floor(s / 3600)}h${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}m` : s >= 60 ? `${Math.floor(s / 60)}m${String(s % 60).padStart(2, '0')}s` : `${s}s`;
};

// ---- inputs ---------------------------------------------------------------------------------------------------
/** Distinct texts in first-seen order. A line being written while we read (the last one) is skipped. */
function loadStatements(file) {
  const seen = new Map();
  let bad = 0;
  let lines = 0;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    lines++;
    let o;
    try {
      o = JSON.parse(line);
    } catch {
      bad++;
      continue;
    }
    if (!o || typeof o.text !== 'string' || !Array.isArray(o.values)) {
      bad++;
      continue;
    }
    if (!seen.has(o.text)) seen.set(o.text, { id: sha(o.text).slice(0, 12), text: o.text, values: o.values, from: o.from ?? null });
  }
  return { list: [...seen.values()], bad, lines };
}

/**
 * hot.json: named lists of ids, e.g. { "hot_host": ["<uuid>", ...], "busy_room_livekit": ["oda-<uuid>"],
 * "busy_family": [3, 4], "gift_pair_hot": [["<uuid>", "<uuid>", 812]], "gift_id": { "most_common": "g1" },
 * "cold_user": [...], "ordinary_room": [...] }.
 *   - a list of uuids (also inside a prefix such as "oda-<uuid>"): what they are (people, rooms, agencies) is looked
 *     up in the database (classifyLists);
 *   - a list of whole numbers: ids of the entity its name says (busy_family: families), see INT_KINDS;
 *   - a list of [uuid, uuid, ...] items: pairs, tried together in two uuid parameters of people;
 *   - an object of name → text (gift_id): values for a text parameter compared with the column of that name;
 *   - lists named cold* or ordinary* are the typical values of their kind (the base set's); the rest are hot;
 *   - keys starting with "_", objects of objects (value_skew) and anything else are not used.
 */
const ID_RE = /^(.*?)([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
/** Integer id kinds, by a word in a list name, column or table; the first that matches wins (gift_events: gift). */
const INT_KINDS = ['comment', 'gift', 'pk', 'bond', 'famil', 'moment', 'device', 'event', 'call', 'purchase', 'ticket', 'sanction'];
/** Words in list names that say how hot, not what. */
const STOP = new Set(['hot', 'busy', 'most', 'heavy', 'big', 'user', 'users', 'ordinary', 'recent', 'cold', 'closed', 'resting', 'shared', 'crowd', 'top', 'pair', 'to', 'with', 'by', 'of', 'the', 'liked', 'long', 'account', 'livekit', 'log', 'id', 'ids', 'support', 'relationship']);
const tokensOf = (name) => name.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length >= 2 && !STOP.has(t));
const intKindOf = (words) => {
  for (const k of INT_KINDS) for (const w of words) if (w && w.includes(k)) return k;
  return null;
};
const isTypicalList = (name) => /^(cold|ordinary)/i.test(name);

function loadHot(file, only) {
  const r = { lists: [], pairs: [], values: [], ignored: [], missing: false };
  if (!fs.existsSync(file)) {
    r.missing = true;
    return r;
  }
  const j = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const [name, v] of Object.entries(j)) {
    if (name.startsWith('_')) continue;
    const items = Array.isArray(v) ? v : typeof v === 'string' || typeof v === 'number' ? [v] : null;
    if (items) {
      const uuids = [];
      const ints = [];
      const pairs = [];
      let other = 0;
      for (const x of items) {
        if (Array.isArray(x)) {
          const ids = x.filter((y) => typeof y === 'string' && ID_RE.test(y)).map((y) => ID_RE.exec(y)[2].toLowerCase());
          if (ids.length >= 2) pairs.push([ids[0], ids[1]]);
          else other++;
        } else if (typeof x === 'string' && ID_RE.test(x)) uuids.push(ID_RE.exec(x)[2].toLowerCase());
        else if (Number.isSafeInteger(x) || (typeof x === 'string' && /^\d+$/.test(x))) ints.push(String(x));
        else other++;
      }
      if (pairs.length) r.pairs.push({ name, pairs });
      if (uuids.length) r.lists.push({ name, type: 'uuid', ids: [...new Set(uuids)], typical: isTypicalList(name) });
      else if (ints.length) {
        const kind = intKindOf(tokensOf(name));
        if (kind) r.lists.push({ name, type: 'int', kind, ids: [...new Set(ints)], typical: isTypicalList(name) });
        else r.ignored.push(`${name} (numbers, no known kind)`);
      } else if (!pairs.length) r.ignored.push(`${name}${other ? ' (no ids)' : ' (empty)'}`);
    } else if (v && typeof v === 'object') {
      const vals = Object.entries(v).filter(([, x]) => typeof x === 'string' || typeof x === 'number');
      if (vals.length && vals.length === Object.keys(v).length) r.values.push({ column: name.toLowerCase(), values: vals.map(([k, x]) => ({ name: k, value: x })) });
      else r.ignored.push(`${name} (not a list)`);
    }
  }
  if (only) {
    for (const n of only) if (!r.lists.some((l) => l.name === n) && !r.pairs.some((p) => p.name === n)) r.ignored.push(`--lists ${n}: no such list`);
    r.lists = r.lists.filter((l) => l.typical || only.includes(l.name));
    r.pairs = r.pairs.filter((p) => only.includes(p.name));
  }
  return r;
}

/** What each uuid list holds, from the database: people, rooms or agencies (by primary key); else "other". */
async function classifyLists(c, hot) {
  const all = [...new Set(hot.lists.filter((l) => l.type === 'uuid').flatMap((l) => l.ids))];
  const kindOf = new Map();
  for (const [kind, table] of [['user', 'users'], ['room', 'rooms'], ['agency', 'agencies']]) {
    try {
      for (const row of (await c.query(`SELECT id::text AS id FROM ${table} WHERE id = ANY($1::uuid[])`, [all])).rows) if (!kindOf.has(row.id)) kindOf.set(row.id, kind);
    } catch {}
  }
  for (const l of hot.lists) {
    if (l.type !== 'uuid') continue;
    const counts = {};
    for (const id of l.ids) {
      const k = kindOf.get(id) ?? 'other';
      counts[k] = (counts[k] ?? 0) + 1;
    }
    l.kind = Object.entries(counts).sort((p, q2) => q2[1] - p[1])[0]?.[0] ?? 'other';
    l.missing = l.ids.filter((id) => !kindOf.has(id)).length;
  }
  for (const p of hot.pairs) p.kind = p.pairs.every(([x, y]) => kindOf.get(x) === 'user' && kindOf.get(y) === 'user') ? 'user' : 'other';
}

// ---- what a parameter is compared with --------------------------------------------------------------------
const SQL_WORDS = new Set(['where', 'on', 'set', 'join', 'left', 'right', 'inner', 'outer', 'full', 'cross', 'using', 'group', 'order', 'limit', 'values', 'select', 'returning', 'natural', 'lateral', 'for', 'union', 'with', 'and', 'or', 'default', 'as', 'having', 'window', 'offset', 'fetch', 'only', 'not', 'exists', 'case', 'when', 'then', 'else', 'end', 'is', 'null', 'in', 'any', 'all', 'some', 'coalesce', 'least', 'greatest']);
/** Tables and aliases of a text (FROM / JOIN / UPDATE / INTO), and its main table. */
function sqlTables(text) {
  const lower = text.toLowerCase();
  const aliases = new Map();
  let first = null;
  for (const m of lower.matchAll(/\b(?:from|join|update|into)\s+(?:only\s+)?([a-z_]\w*)(?:\s+(?:as\s+)?([a-z_]\w*))?/g)) {
    if (SQL_WORDS.has(m[1])) continue;
    first ??= m[1];
    aliases.set(m[1], m[1]);
    if (m[2] && !SQL_WORDS.has(m[2])) aliases.set(m[2], m[1]);
  }
  const main = /\b(?:update|delete\s+from|insert\s+into)\s+(?:only\s+)?([a-z_]\w*)/.exec(lower)?.[1] ?? first;
  return { lower, aliases, main };
}
/** The columns `$n` is compared with (`col = $n`, `$n = t.col`, `col IN ($n`, `col = ANY($n)`, INSERT's column), with tables. */
function paramRefs(tables, n) {
  const p = `\\$${n}(?!\\d)`;
  const ident = '([a-z_]\\w*(?:\\.[a-z_]\\w*)?)';
  const cast = '(?:\\s*::\\s*[a-z_][\\w ]*?(?:\\[\\])?)?';
  const refs = [];
  const add = (id, table = null) => {
    const [q2, col] = id.includes('.') ? id.split('.') : [null, id];
    if (SQL_WORDS.has(col)) return;
    const t = table ?? (q2 ? tables.aliases.get(q2) ?? q2 : col === 'id' ? tables.main : null);
    refs.push({ col, table: t });
  };
  for (const re of [
    new RegExp(`${ident}\\s*(?:=|<>|!=)\\s*(?:any\\s*\\(\\s*)?${p}`, 'g'),
    new RegExp(`${p}${cast}\\s*(?:=|<>|!=)\\s*(?:any\\s*\\(\\s*)?${ident}`, 'g'),
    new RegExp(`${ident}\\s+in\\s*\\(\\s*${p}`, 'g'),
  ])
    for (const m of tables.lower.matchAll(re)) add(m[1]);
  const ins = /\binsert\s+into\s+([a-z_]\w*)\s*\(([^)]*)\)\s*values\s*\(/.exec(tables.lower);
  if (ins) {
    const cols = ins[2].split(',').map((s) => s.trim());
    const rest = tables.lower.slice(ins.index + ins[0].length);
    const vals = [];
    let depth = 0;
    let cur = '';
    for (const ch of rest) {
      if (ch === '(') depth++;
      if (ch === ')' && depth-- === 0) break;
      if (ch === ',' && depth === 0) {
        vals.push(cur.trim());
        cur = '';
      } else cur += ch;
    }
    vals.push(cur.trim());
    vals.forEach((v, i) => {
      if (cols[i] && new RegExp(`^${p}${cast}$`).test(v)) add(cols[i], ins[1]);
    });
  }
  return refs;
}
const uuidKindOf = (refs, prefix) => {
  if (prefix && /oda|room/i.test(prefix)) return 'room';
  const words = refs.map((r) => (r.col === 'id' ? r.table ?? '' : r.col));
  if (words.some((w) => w.includes('room'))) return 'room';
  if (words.some((w) => w.includes('agenc'))) return 'agency';
  return 'user';
};
const intKindOfRefs = (refs) => intKindOf(refs.filter((r) => r.col !== 'id').map((r) => r.col)) ?? intKindOf(refs.filter((r) => r.col === 'id').map((r) => r.table));
// ---- value sets -----------------------------------------------------------------------------------------------
const TEXTISH = new Set(['text', 'character varying', 'character', 'name']);
const INTISH = new Set(['smallint', 'integer', 'bigint']);
const TS_TYPES = new Set(['timestamp with time zone', 'timestamp without time zone', 'date']);
const baseType = (t) => t.replace(/\[\]$/, '');
const isArrayType = (t) => t.endsWith('[]');

/** A SQL literal of `type` for a JS value, the way node-pg would send it (pg utils.prepareValue). */
function literal(v, type) {
  if (v === null || v === undefined) return `NULL::${type}`;
  const s = v === '<buffer>' ? '<buffer>' : pgUtils.prepareValue(v);
  if (s === null || s === undefined) return `NULL::${type}`;
  // A NUL would end the query text early (and Postgres text cannot hold one anyway).
  return `${pgUtils.escapeLiteral((Buffer.isBuffer(s) ? s.toString('utf8') : String(s)).replace(/\u0000/g, ''))}::${type}`;
}

/** A captured time close to the capture moved by `shiftMs`, so "the last 7 days" stays the last 7 days. */
function shiftTime(v, type, shiftMs, capturedAt) {
  if (typeof v !== 'string' || !shiftMs) return v;
  const t = Date.parse(v);
  if (Number.isNaN(t) || Math.abs(t - capturedAt) > TS_WINDOW) return v;
  if (type === 'date') {
    const days = Math.round(shiftMs / DAY);
    return days ? new Date(t + days * DAY).toISOString().slice(0, 10) : v;
  }
  return new Date(t + shiftMs).toISOString();
}

/**
 * The value sets for one statement.
 *
 * Parameters that are ids are grouped: positions that held the same captured value are one group (so `$1` and `$3`
 * that were the same person stay the same person). A uuid parameter, a text one holding a uuid (also behind a prefix
 * such as "oda-"), a uuid array, and a whole-number parameter compared with a column of a known id kind (family_id,
 * f.id of families, moment, ...) are ids; the columns they are compared with say their kind (room, agency, else a
 * person; INT_KINDS) and order the hot lists (a parameter compared with `blocked` tries most_blocked first). A text
 * parameter compared with a column that hot.json has values for (gift_id) gets those values.
 *
 * Base: the captured values, each id group replaced by its own typical id of its kind (cold* / ordinary* lists; a
 * made-up uuid that matches no row when there is none; whole numbers stay as captured then), times near the capture
 * moved to now. Then hot sets, at most `cap`: the groups take turns, each trying its hot ids in the order of
 * candidatesFor; an array gets [hot] and [hot, 3 typical]; pairs (two people with much between them) go into the
 * first two person groups, both ways round, and keep up to 4 places.
 */
function buildSets(text, types, captured, ctx) {
  const notes = [];
  if (captured.length > types.length) notes.push(`${captured.length - types.length} extra captured value(s) dropped`);
  if (captured.length < types.length) notes.push(`${types.length - captured.length} parameter(s) without a captured value: NULL`);
  if (JSON.stringify(captured).includes('\\u0000')) notes.push('NUL characters removed from the values (Postgres text cannot hold them: the API call itself failed)');
  const tables = sqlTables(text);
  const taken = {};
  /** The next typical id of a kind; past the list: a made-up uuid that matches no row, or null for numbers. */
  const takeTypical = (kind, type) => {
    const pool = ctx.typical[`${type}:${kind}`] ?? [];
    const i = (taken[`${type}:${kind}`] = (taken[`${type}:${kind}`] ?? 0) + 1) - 1;
    if (i < pool.length) return type === 'int' ? Number(pool[i]) : pool[i];
    return type === 'uuid' ? `c01d0000-0000-4000-8000-${String(i - pool.length + 1).padStart(12, '0')}` : null;
  };
  const idOf = (x) => (typeof x === 'string' ? ID_RE.exec(x) : null);

  // Pass 1: which parameters are ids (grouped by captured value), arrays of ids, or have known values.
  const vals = types.map((_, i) => (i < captured.length ? captured[i] : null));
  const groups = new Map(); // key -> { type, kind?, positions: [{ i, prefix }], refs }
  const arrays = []; // { i, type, kind?, refs }
  const valueParams = []; // { i, list, array }
  types.forEach((type, i) => {
    const v = vals[i];
    const bt = baseType(type);
    const arr = isArrayType(type);
    const refs = paramRefs(tables, i + 1);
    let key = null;
    let pos = null;
    if (!arr && ((bt === 'uuid' && (v === null || idOf(v))) || (TEXTISH.has(bt) && idOf(v)))) {
      const m = v === null ? null : idOf(v);
      key = m ? `uuid:${m[2].toLowerCase()}` : `uuid:null#${i}`;
      pos = { i, prefix: m && TEXTISH.has(bt) ? m[1] : '' };
      if (!groups.has(key)) groups.set(key, { type: 'uuid', positions: [], refs: [] });
    } else if (arr && ((bt === 'uuid' && (v === null || (Array.isArray(v) && v.every((x) => x === null || idOf(x))))) || (TEXTISH.has(bt) && Array.isArray(v) && v.length && v.every(idOf)))) {
      // Text arrays keep their elements' prefix ("oda-<uuid>").
      arrays.push({ i, type: 'uuid', refs, prefix: TEXTISH.has(bt) ? idOf(v[0])[1] : '' });
    } else if (INTISH.has(bt)) {
      const kind = intKindOfRefs(refs);
      if (kind && ctx.hasKind[`int:${kind}`]) {
        if (arr) arrays.push({ i, type: 'int', kind, refs });
        else {
          key = `int:${kind}:${v}`;
          pos = { i, prefix: '' };
          if (!groups.has(key)) groups.set(key, { type: 'int', kind, positions: [], refs: [] });
        }
      }
    } else if (TEXTISH.has(bt)) {
      const list = ctx.valueLists.find((l) => refs.some((r) => r.col === l.column));
      if (list) valueParams.push({ i, list, array: arr });
    }
    if (key) {
      groups.get(key).positions.push(pos);
      groups.get(key).refs.push(...refs);
    }
  });

  // Pass 2: kinds (from every place a group is used) and the base values.
  const base = types.map((type, i) => (TS_TYPES.has(baseType(type)) && !isArrayType(type) ? shiftTime(vals[i], baseType(type), ctx.shiftMs, ctx.capturedAt) : vals[i]));
  for (const g of groups.values()) {
    if (g.type === 'uuid') g.kind = uuidKindOf(g.refs, g.positions.find((p) => p.prefix)?.prefix ?? '');
    const captured0 = vals[g.positions[0].i];
    g.base = captured0 === null ? null : takeTypical(g.kind, g.type) ?? captured0;
    for (const p of g.positions) base[p.i] = g.base === null ? null : g.type === 'int' ? g.base : p.prefix + g.base;
  }
  for (const a of arrays) {
    a.prefix ??= '';
    if (a.type === 'uuid') a.kind = uuidKindOf(a.refs, a.prefix);
    const v = vals[a.i];
    if (Array.isArray(v)) base[a.i] = v.map((x) => (x === null ? null : a.type === 'uuid' ? a.prefix + takeTypical(a.kind, 'uuid') : takeTypical(a.kind, 'int') ?? x));
  }

  // Hot candidates for a parameter: each id once (many lists share their top ids: the top host is also the most
  // called, followed, visited, ...); the first ids of lists before second ids; among those, ids from lists whose names
  // match the words of the compared columns and tables first (most_blocked for `blocked`), then the ids hottest across
  // all lists (the sum of 1/(rank+1) over the lists holding them); labelled with their best list (hot_* first).
  const candidatesFor = (kind, type, refs) => {
    const words = refs.flatMap((r) => [r.col, r.table ?? '']).flatMap((w) => w.split('_')).filter((w) => w.length >= 3);
    const affinity = (l) => tokensOf(l.name).filter((t) => t.length >= 3 && words.some((w) => w.startsWith(t.slice(0, 4)))).length;
    const pref = (name) => (/^hot_/.test(name) ? 0 : /^(big|busy)_/.test(name) ? 1 : 2);
    const byId = new Map();
    for (const l of ctx.hotLists) {
      if (l.kind !== kind || l.type !== type) continue;
      const aff = affinity(l);
      l.ids.forEach((id, rank) => {
        if (!byId.has(id)) byId.set(id, []);
        byId.get(id).push({ name: l.name, rank, aff });
      });
    }
    return [...byId.entries()]
      .map(([id, ins]) => {
        const best = ins.slice().sort((p, q2) => q2.aff - p.aff || p.rank - q2.rank || pref(p.name) - pref(q2.name) || p.name.length - q2.name.length)[0];
        const heat = ins.reduce((n, x) => n + 1 / (x.rank + 1), 0);
        return { id, list: best.name, rank: best.rank, aff: best.aff, minRank: Math.min(...ins.map((x) => x.rank)), heat, also: ins.filter((x) => x !== best).map((x) => `${x.name}[${x.rank}]`) };
      })
      .sort((p, q2) => p.minRank - q2.minRank || q2.aff - p.aff || q2.heat - p.heat || pref(p.list) - pref(q2.list));
  };
  const conv = (type, x) => (type === 'int' ? Number(x) : x);
  const sources = [];
  for (const g of groups.values()) {
    const at = g.positions.map((p) => p.i + 1);
    sources.push(
      candidatesFor(g.kind, g.type, g.refs).map((h) => {
        const v = base.slice();
        for (const p of g.positions) v[p.i] = g.type === 'int' ? conv('int', h.id) : p.prefix + h.id;
        return { label: `${at.map((n) => '$' + n).join(',')}=${h.list}[${h.rank}]`, hot: { list: h.list, rank: h.rank, id: h.id, at, ...(h.also.length ? { alsoIn: h.also } : {}) }, values: v };
      }),
    );
  }
  for (const a of arrays) {
    // Up to 3 typical ids to go with the hot one (the base's may be among them: typical either way).
    const pool = ctx.typical[`${a.type}:${a.kind}`] ?? [];
    const more = (pool.length ? pool.slice(0, 3).map((x) => conv(a.type, x)) : a.type === 'uuid' ? [1, 2, 3].map((n) => `c01d0000-0000-4000-8000-${String(900 + n).padStart(12, '0')}`) : []).map((x) => (a.type === 'uuid' ? a.prefix + x : x));
    sources.push(
      candidatesFor(a.kind, a.type, a.refs).flatMap((h) =>
        (more.length ? [false, true] : [false]).map((withMore) => {
          const v = base.slice();
          const hot = a.type === 'uuid' ? a.prefix + h.id : conv(a.type, h.id);
          v[a.i] = withMore ? [hot, ...more] : [hot];
          return { label: `$${a.i + 1}=[${h.list}[${h.rank}]${withMore ? `+${more.length} typical` : ''}]`, hot: { list: h.list, rank: h.rank, id: h.id, at: [a.i + 1], array: withMore ? 'with-typical' : 'alone' }, values: v };
        }),
      ),
    );
  }
  for (const vp of valueParams)
    sources.push(
      vp.list.values.map((x) => {
        const v = base.slice();
        v[vp.i] = vp.array ? [x.value] : x.value;
        return { label: `$${vp.i + 1}=${vp.list.column}.${x.name}`, hot: { list: vp.list.column, rank: 0, id: String(x.value), at: [vp.i + 1] }, values: v };
      }),
    );
  // Pairs: two people with much between them, in the first two person groups, both ways round.
  const people = [...groups.values()].filter((g) => g.type === 'uuid' && g.kind === 'user');
  const pairSets = [];
  if (people.length >= 2) {
    const [g1, g2] = people;
    const a1 = g1.positions.map((p) => '$' + (p.i + 1)).join(',');
    const a2 = g2.positions.map((p) => '$' + (p.i + 1)).join(',');
    const longest = Math.max(0, ...ctx.pairs.map((p) => p.pairs.length));
    for (let rank = 0; rank < longest; rank++)
      for (const p of ctx.pairs) {
        const pr = p.pairs[rank];
        if (!pr) continue;
        for (const [x, y, label] of [
          [pr[0], pr[1], `${a1}/${a2}`],
          [pr[1], pr[0], `${a2}/${a1}`],
        ]) {
          const v = base.slice();
          for (const q2 of g1.positions) v[q2.i] = q2.prefix + x;
          for (const q2 of g2.positions) v[q2.i] = q2.prefix + y;
          pairSets.push({ label: `${label}=${p.name}[${rank}]`, hot: { list: p.name, rank, id: `${pr[0]} ${pr[1]}`, at: [...g1.positions, ...g2.positions].map((q2) => q2.i + 1), pair: true }, values: v });
        }
      }
  }
  // Sources take turns; pairs keep up to 4 places (more when the others run short).
  const rr = [];
  for (let k = 0; sources.some((s) => s.length > k); k++) for (const s of sources) if (s[k]) rr.push(s[k]);
  const pairTake = Math.min(pairSets.length, Math.max(4, ctx.cap - rr.length), ctx.cap);
  const sets = [{ label: 'base', values: base }, ...rr.slice(0, Math.min(rr.length, ctx.cap - pairTake)), ...pairSets.slice(0, pairTake)];
  for (const s of sets) s.literals = s.values.map((v, i) => literal(v, types[i]));
  return {
    sets,
    notes,
    idParams: [...groups.values()].map((g) => ({ at: g.positions.map((p) => p.i + 1), kind: g.kind, type: g.type })),
    idArrays: arrays.map((a) => ({ at: a.i + 1, kind: a.kind, type: a.type })),
    valueParams: valueParams.map((vp) => ({ at: vp.i + 1, column: vp.list.column })),
  };
}

// ---- plans ----------------------------------------------------------------------------------------------------
function walk(plan, fn, depth = 0) {
  fn(plan, depth);
  for (const p of plan.Plans ?? []) walk(p, fn, depth + 1);
}
function nodeLabel(p) {
  let s = p['Node Type'] === 'ModifyTable' && p.Operation ? `${p.Operation}` : p['Node Type'];
  if (p['Relation Name']) s += ` ${p['Relation Name']}`;
  if (p['Index Name']) s += ` ${p['Index Name']}`;
  if (p['CTE Name']) s += ` ${p['CTE Name']}`;
  if (p['Function Name']) s += ` ${p['Function Name']}()`;
  return s;
}
const INTERESTING = /Join|Nested Loop|BitmapAnd|BitmapOr|Sort|Aggregate|Limit|Unique|Materialize|Gather|Append|Hash$/;
/** Node list (top three, then every scan and join), a signature of the whole tree, and what it does. */
function planInfo(plans) {
  const all = [];
  let writes = false;
  let locks = false;
  for (const top of plans)
    walk(top.Plan, (p, d) => {
      const executed = p['Actual Loops'] === undefined ? null : p['Actual Loops'] > 0;
      all.push({ d, label: nodeLabel(p), rows: p['Actual Rows'] === undefined ? null : p['Actual Rows'] * Math.max(p['Actual Loops'], 1), executed, scan: !!(p['Relation Name'] || p['Index Name']) });
      if (p['Node Type'] === 'ModifyTable') writes = true;
      if (p['Node Type'] === 'LockRows') locks = true;
    });
  const sig = sha(all.map((n) => `${n.d}:${n.label}`).join(';')).slice(0, 10);
  const nodes = all
    .filter((n, i) => i < 3 || n.scan || INTERESTING.test(n.label))
    .slice(0, 14)
    .map((n) => `${n.label}${n.executed === false ? ' (never)' : n.rows !== null ? ` (${n.rows})` : ''}`);
  return { sig, nodes, nodeCount: all.length, writes, locks };
}
/** EXPLAIN (FORMAT JSON) result → the list of plans (one per statement the text rewrites to). */
const plansOf = (res) => {
  const doc = res.rows[0]['QUERY PLAN'];
  return Array.isArray(doc) ? doc : [doc];
};
const costOf = (plans) => plans.reduce((s, p) => s + p.Plan['Total Cost'], 0);
/** Rough length of a plan's range table when the planner's own dump isn't available. */
function estimateRelations(plans) {
  let n = 0;
  for (const top of plans)
    walk(top.Plan, (p) => {
      if (p['Relation Name'] || /Subquery Scan|CTE Scan|Function Scan|Values Scan|Table Function Scan|WorkTable Scan/.test(p['Node Type'])) n++;
    });
  return Math.max(n, 1);
}

// ---- one statement --------------------------------------------------------------------------------------------
async function q(c, text, values) {
  try {
    return await (values ? c.query(text, values) : c.query(text));
  } catch (e) {
    e.during ??= oneLine(text, 80); // which of our commands failed, for internal errors
    throw e;
  }
}

/** One EXPLAIN ANALYZE of the prepared statement under a forced plan mode, in a savepoint rolled back after. */
async function runOnce(c, mode, sql, extra = '') {
  for (let attempt = 0; ; attempt++) {
    await q(c, `SAVEPOINT r; SET LOCAL plan_cache_mode = force_${mode}_plan; SET LOCAL statement_timeout = ${O.timeoutMs}; SET LOCAL lock_timeout = ${O.lockMs}${extra}`);
    let out;
    const t0 = performance.now();
    try {
      const plans = plansOf(await q(c, sql));
      const top = plans[0];
      out = {
        planMs: plans.reduce((s, p) => s + (p['Planning Time'] ?? 0), 0),
        execMs: plans.reduce((s, p) => s + (p['Execution Time'] ?? 0), 0),
        wallMs: performance.now() - t0,
        cost: costOf(plans),
        rows: top.Plan['Actual Rows'],
        buffers: plans.reduce((s, p) => s + (p.Plan['Shared Hit Blocks'] ?? 0) + (p.Plan['Shared Read Blocks'] ?? 0), 0),
        read: plans.reduce((s, p) => s + (p.Plan['Shared Read Blocks'] ?? 0), 0),
        temp: plans.reduce((s, p) => s + (p.Plan['Temp Read Blocks'] ?? 0) + (p.Plan['Temp Written Blocks'] ?? 0), 0),
        jit: plans.reduce((s, p) => s + (p.JIT ? (p.JIT.Functions ?? 1) : 0), 0),
        ...planInfo(plans),
      };
    } catch (e) {
      if (isConnErr(e)) throw e;
      out = { error: errInfo(e), timedOut: e.code === '57014', wallMs: performance.now() - t0 };
    }
    await q(c, 'ROLLBACK TO SAVEPOINT r; RELEASE SAVEPOINT r');
    // A lock another worker holds for a moment, or a deadlock with one: once more.
    if (out.error && ['55P03', '40P01'].includes(out.error.code) && attempt === 0) continue;
    return out;
  }
}

/** Median and plan of a mode's runs. ms = planning + execution (what one call costs the server). */
function statsOf(runs) {
  const ok = runs.filter((r) => !r.error);
  const bad = runs.find((r) => r.error);
  const s = { ok: ok.length > 0, n: ok.length };
  if (bad) {
    if (bad.timedOut) s.timedOut = true;
    else s.error = bad.error;
  }
  if (ok.length) {
    const last = ok[ok.length - 1];
    Object.assign(s, {
      ms: round(median(ok.map((r) => r.planMs + r.execMs))),
      execMs: round(median(ok.map((r) => r.execMs))),
      planMs: round(median(ok.map((r) => r.planMs))),
      runs: ok.map((r) => round(r.planMs + r.execMs)),
      cost: round(last.cost, 2),
      rows: last.rows,
      buffers: last.buffers,
      read: Math.max(...ok.map((r) => r.read)),
      temp: last.temp,
      jit: last.jit,
      sig: last.sig,
      nodes: last.nodes,
      writes: last.writes,
      locks: last.locks,
    });
  }
  return s;
}

/**
 * Custom vs generic for one value set. A timed-out mode counts as the timeout (a lower bound). `sameWork`: the same
 * plan tree, the same buffers and the same JIT use, so a gap in time can only be noise (not flagged).
 */
function compare(cu, ge, o = O) {
  const cms = cu.ok ? cu.ms : cu.timedOut ? o.timeoutMs : null;
  const gms = ge.ok ? ge.ms : ge.timedOut ? o.timeoutMs : null;
  if (cms == null || gms == null || (!cu.ok && !ge.ok)) return { comparable: false };
  const ratio = gms / Math.max(cms, 0.001);
  const deltaMs = gms - cms;
  const samePlan = !!(cu.sig && cu.sig === ge.sig);
  const sameWork = samePlan && cu.buffers === ge.buffers && !!cu.jit === !!ge.jit;
  const slower = ratio >= o.minRatio && deltaMs >= o.minMs;
  return { comparable: true, ratio: round(ratio, 2), deltaMs: round(deltaMs), samePlan, sameWork, flagged: slower && !sameWork, noise: slower && sameWork, genericTimedOut: !ge.ok && !!ge.timedOut };
}

/** Both plans for one value set: interleaved runs, a second round when it looks slower, a JIT-less run if JIT may be why. */
async function measureRuns(c, sql, ctx, genericCost) {
  const runs = { custom: [], generic: [] };
  // Interleaved (custom, generic, custom, ...) so a moment of load hits both; a mode that failed or timed out is
  // not run again.
  const go = async (n) => {
    for (let r = 0; r < n; r++) for (const mode of ['custom', 'generic']) if (!runs[mode].some((x) => x.error)) runs[mode].push(await runOnce(c, mode, sql));
  };
  // One run of each first: the same plan doing the same work (tree, buffers, JIT) can never be a finding, so such a
  // set (a primary-key lookup, most sets) stops there; any other goes on to the full count.
  await go(1);
  const fkError = [...runs.custom, ...runs.generic].some((x) => x.error?.code === '23503');
  let custom = statsOf(runs.custom);
  let generic = statsOf(runs.generic);
  let cmp = compare(custom, generic);
  if (fkError || (cmp.comparable && cmp.sameWork)) return { custom, generic, cmp, fkError };
  await go(O.reps - 1);
  custom = statsOf(runs.custom);
  generic = statsOf(runs.generic);
  cmp = compare(custom, generic);
  let confirmed;
  // Looks slower: as many runs again, and the median over all of them, so one stall doesn't make a finding.
  if ((cmp.flagged || cmp.noise) && generic.ok && custom.ok) {
    const first = { customMs: custom.ms, genericMs: generic.ms };
    await go(O.reps);
    custom = statsOf(runs.custom);
    generic = statsOf(runs.generic);
    cmp = compare(custom, generic);
    confirmed = { ...first, still: !!cmp.flagged };
  }
  // Slower or timed out, and JIT compiled the generic plan (its cost is over jit_above_cost) but not the custom one:
  // once more without JIT, to tell the plan's own time from the compiling (JIT use is fixed when a plan is made, but
  // jit = off at run time still stops it).
  let genericJitOff;
  const jitSuspect = ctx.jitOn && !custom.jit && (generic.jit > 0 || (!generic.ok && genericCost > ctx.jitAboveCost));
  if (jitSuspect && (cmp.flagged || cmp.genericTimedOut)) {
    const x = await runOnce(c, 'generic', sql, '; SET LOCAL jit = off');
    genericJitOff = x.error ? { ok: false, timedOut: !!x.timedOut, error: x.timedOut ? undefined : x.error } : { ok: true, ms: round(x.planMs + x.execMs), buffers: x.buffers };
  }
  return { custom, generic, cmp, confirmed, genericJitOff, fkError };
}

async function measureSet(c, name, set, ctx, genericCost) {
  const sql = `EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON) EXECUTE ${name}(${set.literals.join(', ')})`;
  let m = await measureRuns(c, sql, ctx, genericCost);
  let triggersOff = false;
  // A write whose cold or hot ids aren't rows its foreign keys accept (a user id where a device id belongs): the same
  // runs without triggers (session_replication_role = replica: no FK checks, no user triggers), for both plans. Set
  // for the transaction, outside the runs' savepoints: changing it empties the plan cache, which per run would make
  // every generic run plan again.
  if (m.fkError && ctx.superuser) {
    triggersOff = true;
    await q(c, 'SET LOCAL session_replication_role = replica');
    try {
      m = await measureRuns(c, sql, ctx, genericCost);
    } finally {
      await q(c, 'SET LOCAL session_replication_role = origin');
    }
  }
  return {
    label: set.label,
    hot: set.hot,
    values: set.values.map(shortValue),
    ...(triggersOff ? { triggersOff } : {}),
    custom: m.custom,
    generic: m.generic,
    ...m.cmp,
    confirmed: m.confirmed,
    genericJitOff: m.genericJitOff,
  };
}

/**
 * What plan_cache_mode = auto does with the base values, asked of Postgres itself: a fresh prepared statement, five
 * EXPLAIN EXECUTEs (custom plans; EXPLAIN goes through the same plan cache as Bind/Execute), a sixth, and
 * pg_prepared_statements.generic_plans says which plan the sixth got. The first custom plan is also dumped by the
 * planner (debug_print_plan, to this connection only) for the length of its range table, which is what Postgres
 * charges for planning: custom cost + 1000 * cpu_operator_cost * (range table entries + 1) (plancache.c
 * cached_plan_cost), compared with the generic plan's cost (choose_custom_plan: generic if generic < average custom).
 */
async function autoChoice(c, autoName, base, ctx) {
  const exec = `EXPLAIN (FORMAT JSON) EXECUTE ${autoName}(${base.literals.join(', ')})`;
  const r = {};
  await q(c, `SAVEPOINT a; SET LOCAL plan_cache_mode = auto; SET LOCAL statement_timeout = ${O.timeoutMs}`);
  try {
    const costs = [];
    let firstPlans;
    if (ctx.superuser) {
      const dumps = [];
      const onNotice = (m) => {
        if (m && m.message === 'plan:' && typeof m.detail === 'string') dumps.push(m.detail);
      };
      c.on('notice', onNotice);
      try {
        // log_min_messages: the dump goes to this client only, not into the server's log.
        await q(c, 'SET LOCAL log_min_messages = panic; SET LOCAL client_min_messages = log; SET LOCAL debug_pretty_print = off; SET LOCAL debug_print_plan = on');
        firstPlans = plansOf(await q(c, exec));
        await q(c, 'SET LOCAL debug_print_plan = off; SET LOCAL client_min_messages = notice');
      } finally {
        c.off('notice', onNotice);
      }
      costs.push(costOf(firstPlans));
      if (dumps.length) {
        r.rangeTable = dumps.reduce((n, d) => n + (d.match(/\{RANGETBLENTRY\b/g)?.length ?? 0), 0);
        r.statements = dumps.length;
        r.rangeTableExact = true;
      }
    }
    while (costs.length < 5) {
      const p = plansOf(await q(c, exec));
      firstPlans ??= p;
      costs.push(costOf(p));
    }
    if (r.rangeTable === undefined) {
      r.rangeTable = estimateRelations(firstPlans);
      r.statements = firstPlans.length;
      r.rangeTableExact = false;
    }
    const sixth = plansOf(await q(c, exec));
    const ps = (await q(c, 'SELECT generic_plans, custom_plans FROM pg_prepared_statements WHERE name = $1', [autoName])).rows[0];
    r.counters = { generic: Number(ps.generic_plans), custom: Number(ps.custom_plans) };
    r.choice = r.counters.generic > 0 ? 'generic' : 'custom';
    r.customCost = round(mean(costs), 2);
    r.planningCost = round(1000 * ctx.cpuOperatorCost * (r.rangeTable + r.statements), 2);
    r.avgCustomCost = round(mean(costs) + 1000 * ctx.cpuOperatorCost * (r.rangeTable + r.statements), 2);
    if (r.choice === 'generic') r.genericCost = round(costOf(sixth), 2);
    r.basePlan = planInfo(firstPlans).nodes;
    // The generic plan itself (built at the sixth call either way): its cost and shape even when running it times out.
    await q(c, 'SET LOCAL plan_cache_mode = force_generic_plan');
    const gp = plansOf(await q(c, exec));
    r.genericCost ??= round(costOf(gp), 2);
    r.genericPlan = planInfo(gp).nodes;
  } catch (e) {
    if (isConnErr(e)) throw e;
    r.error = errInfo(e);
  } finally {
    await q(c, 'ROLLBACK TO SAVEPOINT a; RELEASE SAVEPOINT a');
  }
  return r;
}

async function measureStatement(w, st, ctx) {
  const c = w.client;
  const t0 = performance.now();
  const rec = { id: st.id, text: st.text, from: st.from, captured: st.values.map(shortValue), status: 'ok', worker: w.id, timeoutMs: O.timeoutMs };
  const done = () => {
    rec.elapsedMs = Math.round(performance.now() - t0);
    rec.at = new Date().toISOString();
    return rec;
  };
  if (UNSAFE.test(st.text)) {
    rec.status = 'skipped_unsafe';
    return done();
  }
  const name = `m${w.id}_${++w.seq}`;
  try {
    // Prepared statements are not transactional: made (and checked) before the transaction.
    try {
      await q(c, `PREPARE ${name} AS ${st.text}`);
    } catch (e) {
      if (isConnErr(e)) throw e;
      rec.status = 'prepare_error';
      rec.error = errInfo(e);
      return done();
    }
    await q(c, `PREPARE ${name}a AS ${st.text}`);
    rec.types = (await q(c, 'SELECT parameter_types::text[] AS t FROM pg_prepared_statements WHERE name = $1', [name])).rows[0]?.t ?? [];
    if (!rec.types.length) {
      rec.status = 'no_params';
      return done();
    }
    const { sets, notes, idParams, idArrays, valueParams } = buildSets(st.text, rec.types, st.values, ctx);
    rec.idParams = idParams;
    rec.idArrays = idArrays;
    if (valueParams.length) rec.valueParams = valueParams;
    if (notes.length) rec.notes = notes;
    rec.sets = [];
    await q(c, 'BEGIN');
    try {
      rec.auto = await autoChoice(c, `${name}a`, sets[0], ctx);
      // Build the measured statement's generic plan before any timed run, so a generic run times the cached plan (as
      // production would run it), not its making.
      await q(c, `SAVEPOINT w; SET LOCAL plan_cache_mode = force_generic_plan; SET LOCAL statement_timeout = ${O.timeoutMs}`);
      await q(c, `EXPLAIN (FORMAT JSON) EXECUTE ${name}(${sets[0].literals.join(', ')})`).catch((e) => {
        if (isConnErr(e)) throw e;
      });
      await q(c, 'ROLLBACK TO SAVEPOINT w; RELEASE SAVEPOINT w');
      for (let i = 0; i < sets.length; i++) {
        if (i > 0 && performance.now() - t0 > O.budgetMs) {
          rec.skippedSets = sets.length - i;
          rec.status = 'partial_budget';
          break;
        }
        const r = await measureSet(c, name, sets[i], ctx, rec.auto?.genericCost);
        rec.sets.push(r);
        // Over the timeout on both plans with cold values: slow either way, not a plan choice; the rest is skipped.
        if (i === 0 && !r.custom.ok && r.custom.timedOut && !r.generic.ok && r.generic.timedOut) {
          rec.skippedSets = sets.length - 1;
          rec.status = 'base_timeout';
          break;
        }
      }
    } finally {
      await q(c, 'ROLLBACK');
    }
  } finally {
    // Whatever happened: no prepared statement and no session lock is left on this connection.
    await q(c, 'DEALLOCATE ALL; SELECT pg_advisory_unlock_all()').catch(() => {
      w.broken = true;
    });
  }
  finishAuto(rec);
  const any = rec.sets.find((s) => s.custom.ok || s.generic.ok);
  rec.writes = !!(any && (any.custom.writes || any.generic.writes));
  rec.locks = !!(any && (any.custom.locks || any.generic.locks));
  return done();
}

/** Postgres's comparison redone from the measured costs: the base's, and for each set "if the first five were this". */
function finishAuto(rec) {
  const au = rec.auto;
  if (!au || au.error || au.customCost === undefined) return;
  const g = rec.sets.find((s) => s.generic.ok)?.generic;
  if (au.genericCost === undefined && g) au.genericCost = g.cost;
  if (au.genericCost === undefined) return;
  au.formula = au.genericCost < au.avgCustomCost ? 'generic' : 'custom';
  au.agrees = au.formula === au.choice;
  au.marginPct = round(((au.avgCustomCost - au.genericCost) / au.avgCustomCost) * 100, 1);
  for (const s of rec.sets) {
    if (!s.custom.ok) continue;
    s.autoIfFirst5 = au.genericCost < s.custom.cost + au.planningCost ? 'generic' : 'custom';
    // Postgres averages every custom plan a connection made: with the other calls like the base, the share of calls
    // like this one at which that average passes the generic plan's cost (then the generic plan stays for good).
    if (au.formula === 'custom' && s.custom.cost > au.customCost) s.tipShare = round((au.genericCost - au.avgCustomCost) / (s.custom.cost - au.customCost), 6);
  }
}

// ---- workers --------------------------------------------------------------------------------------------------
async function connect() {
  const c = new pg.Client({
    host: O.host,
    port: O.port,
    user: O.user,
    password: O.password,
    database: O.db,
    application_name: 'measure.mjs',
    connectionTimeoutMillis: 10_000,
    // A net under the per-run SET LOCAL: nothing of ours runs longer than this, nor waits for a lock longer.
    statement_timeout: Math.max(60_000, O.timeoutMs * 4),
    lock_timeout: 5000,
    query_timeout: Math.max(90_000, O.timeoutMs * 6),
  });
  c.on('error', () => {}); // a dropped connection fails its next query; the worker reconnects then
  await c.connect();
  return c;
}

let stopping = false;
let fatal = null;
async function reconnect(w) {
  try {
    await w.client?.end();
  } catch {}
  w.client = null;
  const until = Date.now() + 120_000;
  for (let n = 0; ; n++) {
    try {
      w.client = await connect();
      w.client.on('error', () => {
        w.broken = true;
      });
      w.broken = false;
      return;
    } catch (e) {
      if (Date.now() > until) throw Object.assign(new Error(`cannot connect for 2 minutes: ${e.message}`), { fatal: true });
      await sleep(Math.min(8000, 500 * 2 ** n));
    }
  }
}

async function runWorker(w, queue, ctx, onRecord) {
  while (!stopping && !fatal) {
    const st = queue.shift();
    if (!st) break;
    let rec;
    for (let attempt = 1; attempt <= 2 && !rec; attempt++) {
      try {
        if (!w.client || w.broken) await reconnect(w);
        rec = await measureStatement(w, st, ctx);
      } catch (e) {
        w.broken = true;
        if (e.fatal) {
          fatal = e;
          queue.unshift(st);
          return;
        }
        // Any failure outside the measured statement (a lost connection; a statement timeout that fired just as a run
        // ended and landed on our next command, which leaves node-pg out of step): a fresh connection, once more.
        if (attempt === 2) rec = { id: st.id, text: st.text, from: st.from, status: isConnErr(e) ? 'connection_error' : 'internal_error', error: errInfo(e), worker: w.id, at: new Date().toISOString() };
        else log(`worker ${w.id}: ${isConnErr(e) ? 'connection lost' : 'error'} (${e.code ?? ''} ${e.message}${e.during ? ` during ${e.during}` : ''}); new connection, statement ${st.id} once more`);
      }
    }
    onRecord(rec);
  }
  try {
    await w.client?.end();
  } catch {}
}

// ---- summary --------------------------------------------------------------------------------------------------
function readOut(file) {
  const byId = new Map();
  if (!fs.existsSync(file)) return byId;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const r = JSON.parse(line);
      if (r && r.id) byId.set(r.id, r);
    } catch {}
  }
  return byId;
}

/**
 * Where a text comes from: the API source file holding most of it. The texts were built from template literals, so
 * a line with an interpolated piece doesn't occur in the source as is: every line, and 40-character pieces of the
 * long ones, are looked for; the file matching the most characters wins, at its longest matched piece.
 */
function makeLocator(dir) {
  let files = [];
  try {
    files = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.mjs'))
      .map((f) => ({ f, src: fs.readFileSync(path.join(dir, f), 'utf8') }));
  } catch {
    return () => null;
  }
  const cache = new Map();
  return (text) => {
    if (cache.has(text)) return cache.get(text);
    const pieces = new Set();
    for (const line of text.split('\n').map((l) => l.trim())) {
      if (line.length >= 20) pieces.add(line);
      if (line.length > 60) {
        const words = line.split(' ');
        let cur = '';
        for (const w of words) {
          cur = cur ? `${cur} ${w}` : w;
          if (cur.length >= 40) {
            pieces.add(cur);
            cur = '';
          }
        }
      }
    }
    let best = null;
    for (const { f, src } of files) {
      let score = 0;
      let longest = null;
      for (const p of pieces)
        if (src.includes(p)) {
          score += p.length;
          if (!longest || p.length > longest.length) longest = p;
        }
      if (score && (!best || score > best.score)) best = { score, where: `${f}:${src.slice(0, src.indexOf(longest)).split('\n').length}` };
    }
    cache.set(text, best?.where ?? null);
    return best?.where ?? null;
  };
}

function summarize(records, meta, o = O) {
  const recs = [...records.values()];
  const count = (f) => recs.filter(f).length;
  const status = {};
  for (const r of recs) status[r.status] = (status[r.status] ?? 0) + 1;
  const measured = recs.filter((r) => r.sets?.length);
  const locate = makeLocator(o.src);
  const findings = [];
  let noise = 0;
  let runErrors = 0;
  let timeouts = 0;
  const errorKinds = {};
  const watch = [];
  const autoCount = { generic: 0, custom: 0, unknown: 0, agree: 0, disagree: 0, approx: 0 };
  for (const r of measured) {
    const au = r.auto ?? {};
    if (au.choice) autoCount[au.choice]++;
    else autoCount.unknown++;
    if (au.agrees === true) autoCount.agree++;
    if (au.agrees === false) autoCount.disagree++;
    if (au.rangeTableExact === false) autoCount.approx++;
    let worst = null;
    let worstAny = null;
    let anyNoise = false;
    const ro = { ...o, timeoutMs: r.timeoutMs ?? o.timeoutMs };
    for (const s of r.sets) {
      for (const m of ['custom', 'generic'])
        if (s[m].error) {
          const k = `${s[m].error.code ?? ''} ${String(s[m].error.message).replace(/"[^"]*"/g, '"…"').replace(/\(.*\)=\(.*\)/, '(…)')}`;
          (errorKinds[k] ??= { n: 0, example: r.id }).n++;
        }
      if (s.custom.error || s.generic.error) runErrors++;
      if (s.custom.timedOut || s.generic.timedOut) timeouts++;
      const cmp = compare(s.custom, s.generic, ro);
      if (!cmp.comparable) continue;
      if (cmp.noise) anyNoise = true;
      if (!worstAny || cmp.deltaMs > worstAny.cmp.deltaMs) worstAny = { s, cmp };
      if (cmp.flagged && (!worst || cmp.deltaMs > worst.cmp.deltaMs)) worst = { s, cmp };
    }
    if (anyNoise && !worst) noise++;
    // Not slower by the thresholds, but the generic plan reads far more: a finding in waiting as data grows.
    if (!worst) {
      let wb = null;
      for (const s of r.sets) {
        if (!s.custom.ok || !s.generic.ok) continue;
        const d = s.generic.buffers - s.custom.buffers;
        if (s.generic.buffers >= 10 * Math.max(s.custom.buffers, 1) && d >= 1000 && (!wb || d > wb.d)) wb = { s, d };
      }
      if (wb) watch.push({ r, ...wb });
    }
    if (worst) findings.push({ r, s: worst.s, cmp: worst.cmp, flaggedSets: r.sets.filter((s) => compare(s.custom, s.generic, ro).flagged).map((s) => s.label) });
  }
  findings.sort((p, q2) => q2.cmp.deltaMs - p.cmp.deltaMs);
  const prod = findings.filter((f) => f.r.auto?.choice === 'generic');
  const latent = findings.filter((f) => f.r.auto?.choice !== 'generic');

  const L = [];
  L.push(`measure.mjs — custom vs generic plans`);
  if (meta) {
    L.push(`database ${meta.db} @ ${meta.host}:${meta.port} (${meta.version}); ${meta.settings}`);
    L.push(`statements file: ${meta.statements} (${meta.lines} lines, ${meta.distinct} distinct texts, ${meta.bad} unreadable lines); hot: ${meta.hot}`);
    L.push(`started ${meta.started}, ${fmtDur(meta.elapsedMs)}; ${meta.workers} connections; ${o.reps} runs per plan (median); timeout ${o.timeoutMs} ms; budget ${o.budgetMs / 1000} s per statement`);
    if (meta.warnings?.length) for (const w of meta.warnings) L.push(`WARNING: ${w}`);
  }
  L.push(`thresholds: generic ≥ ${o.minRatio}× custom and ≥ ${o.minMs} ms slower (planning + execution, median), not the same plan doing the same work`);
  L.push('');
  L.push(`records ${recs.length}: ${Object.entries(status).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  L.push(`value sets measured ${measured.reduce((n, r) => n + r.sets.length, 0)}; sets with a run error ${runErrors}; with a timeout ${timeouts}; statements whose only gap was noise (same plan, same buffers) ${noise}`);
  L.push(
    `auto with the base values (5 custom plans, then the 6th): generic ${autoCount.generic}, custom ${autoCount.custom}, unknown ${autoCount.unknown}; ` +
      `cost formula agrees with Postgres ${autoCount.agree}, disagrees ${autoCount.disagree}${autoCount.approx ? ` (range table estimated for ${autoCount.approx})` : ''}`,
  );
  const show = (title, list) => {
    L.push('');
    L.push(`${title}: ${list.length}`);
    list.forEach((f, i) => {
      const { r, s, cmp } = f;
      const au = r.auto ?? {};
      const gms = s.generic.ok ? `${fmtMs(s.generic.ms)} ms` : `≥${r.timeoutMs ?? o.timeoutMs} ms (timeout)`;
      const jit = (m) => (s[m].jit ? ` / JIT ${s[m].jit} fn` : '');
      const where = locate(r.text);
      L.push(
        `${String(i + 1).padStart(3)}. +${fmtMs(cmp.deltaMs)} ms (×${cmp.ratio})  worst ${s.label}: custom ${fmtMs(s.custom.ms)} ms / ${s.custom.buffers ?? '?'} buf${jit('custom')}, ` +
          `generic ${gms} / ${s.generic.buffers ?? '?'} buf${jit('generic')}${s.triggersOff ? ' (triggers off)' : ''}  [${r.id}${where ? ' ' + where : ''}]`,
      );
      L.push(`     ${oneLine(r.text, 200)}`);
      if (s.hot) L.push(`     value: ${s.hot.list}[${s.hot.rank}] = ${s.hot.id} at $${s.hot.at.join(',$')}${s.hot.array ? ` (array, ${s.hot.array})` : ''}; flagged sets: ${f.flaggedSets.join(', ')}`);
      else L.push(`     value: base (captured values, cold ids); flagged sets: ${f.flaggedSets.join(', ')}`);
      L.push(`     custom : ${(s.custom.nodes ?? []).join(' > ')}`);
      L.push(`     generic: ${s.generic.nodes ? s.generic.nodes.join(' > ') : `(timed out; planned:) ${(au.genericPlan ?? []).join(' > ')}`}`);
      if (s.genericJitOff) L.push(`     generic without JIT: ${s.genericJitOff.ok ? `${fmtMs(s.genericJitOff.ms)} ms` : s.genericJitOff.timedOut ? 'still timed out' : `error ${s.genericJitOff.error?.message}`}`);
      if (au.choice) {
        L.push(
          `     auto: ${au.choice}${au.genericCost !== undefined ? ` (generic cost ${au.genericCost} vs custom ${au.customCost} + planning ${au.planningCost} = ${au.avgCustomCost}; margin ${au.marginPct}%)` : ''}` +
            `${s.autoIfFirst5 ? `; if the first five calls had this value: ${s.autoIfFirst5}` : ''}`,
        );
        const tip = r.sets.filter((x) => x.tipShare > 0 && x.tipShare <= 1).sort((p, q2) => p.tipShare - q2.tipShare)[0];
        if (au.choice === 'custom' && tip)
          L.push(`     tips to generic for good once 1 in ${Math.floor(1 / tip.tipShare)} of a connection's calls (${round(tip.tipShare * 100, 2)}%) is like ${tip.label} (custom cost ${tip.custom.cost}), the rest like the base`);
      }
      else L.push(`     auto: unknown${au.error ? ` (${au.error.message})` : ''}`);
    });
  };
  show('FLAGGED, and auto lands on the generic plan with the base values (production runs the slow plan)', prod);
  show('FLAGGED, but auto keeps custom plans with the base values (latent: it can still switch, see "if the first five")', latent);
  const slow = [];
  for (const r of measured) {
    let w = null;
    for (const s of r.sets) {
      const both = Math.min(s.custom.ok ? s.custom.ms : s.custom.timedOut ? (r.timeoutMs ?? o.timeoutMs) : -1, s.generic.ok ? s.generic.ms : s.generic.timedOut ? (r.timeoutMs ?? o.timeoutMs) : -1);
      if (both >= 100 && (!w || both > w.both)) w = { s, both };
    }
    if (w) slow.push({ r, ...w });
  }
  slow.sort((p, q2) => q2.both - p.both);
  watch.sort((p, q2) => q2.d - p.d);
  if (watch.length) {
    L.push('');
    L.push(`not flagged, but the generic plan reads ≥10× the buffers (≥1000 more) for some value: ${watch.length}${watch.length > 15 ? ' (top 15)' : ''}`);
    for (const { r, s, d } of watch.slice(0, 15)) {
      const where = locate(r.text);
      L.push(`  +${d} buf (${s.custom.buffers} → ${s.generic.buffers}), ${fmtMs(s.custom.ms)} → ${fmtMs(s.generic.ms)} ms at ${s.label}; auto ${r.auto?.choice ?? '?'}  [${r.id}${where ? ' ' + where : ''}] ${oneLine(r.text, 90)}`);
    }
  }
  if (slow.length) {
    L.push('');
    L.push(`slow on both plans (≥100 ms for some value; not a plan-cache problem): ${slow.length}${slow.length > 15 ? ' (top 15)' : ''}`);
    for (const { r, s, both } of slow.slice(0, 15)) {
      const where = locate(r.text);
      const t = (m) => (s[m].ok ? fmtMs(s[m].ms) : `≥${r.timeoutMs ?? o.timeoutMs}`);
      L.push(`  ${fmtMs(both)} ms at ${s.label} (custom ${t('custom')}, generic ${t('generic')} ms; ${s.custom.buffers ?? s.generic.buffers ?? '?'} buf)  [${r.id}${where ? ' ' + where : ''}] ${oneLine(r.text, 90)}`);
    }
  }
  const pe = recs.filter((r) => r.status === 'prepare_error');
  if (pe.length) {
    const by = {};
    for (const r of pe) {
      const k = (r.error?.message ?? '').replace(/"[^"]*"/g, '"…"');
      by[k] = (by[k] ?? 0) + 1;
    }
    L.push('');
    L.push(`prepare errors: ${pe.length}`);
    for (const [k, v] of Object.entries(by).sort((p, q2) => q2[1] - p[1]).slice(0, 15)) L.push(`  ${String(v).padStart(4)}  ${k}`);
  }
  const kinds = Object.entries(errorKinds).sort((p, q2) => q2[1].n - p[1].n);
  if (kinds.length) {
    L.push('');
    L.push(`run errors (one per plan and value set; such a set is not compared): ${kinds.reduce((n, [, v]) => n + v.n, 0)}`);
    for (const [k, v] of kinds.slice(0, 15)) L.push(`  ${String(v.n).padStart(4)}  ${k.slice(0, 150)}  (e.g. ${v.example})`);
  }
  const other = recs.filter((r) => ['connection_error', 'internal_error'].includes(r.status));
  if (other.length) {
    L.push('');
    L.push(`not measured (connection or tool error): ${other.length}`);
    for (const r of other.slice(0, 10)) L.push(`  [${r.id}] ${r.status}: ${r.error?.message}  ${oneLine(r.text, 100)}`);
  }
  const json = {
    meta,
    thresholds: { minRatio: o.minRatio, minMs: o.minMs },
    status,
    auto: autoCount,
    slowBoth: slow.map(({ r, s, both }) => ({ id: r.id, where: locate(r.text), label: s.label, ms: both, customMs: s.custom.ms ?? null, genericMs: s.generic.ms ?? null })),
    buffersOnly: watch.map(({ r, s, d }) => ({ id: r.id, where: locate(r.text), label: s.label, customBuffers: s.custom.buffers, genericBuffers: s.generic.buffers, extra: d, customMs: s.custom.ms, genericMs: s.generic.ms, auto: r.auto?.choice ?? null })),
    flagged: findings.map(({ r, s, cmp, flaggedSets }) => ({
      id: r.id,
      where: locate(r.text),
      text: r.text,
      auto: r.auto?.choice ?? null,
      autoMarginPct: r.auto?.marginPct ?? null,
      tip: (() => {
        const t = r.sets.filter((x) => x.tipShare > 0 && x.tipShare <= 1).sort((p, q2) => p.tipShare - q2.tipShare)[0];
        return t ? { label: t.label, share: t.tipShare, oneIn: Math.floor(1 / t.tipShare), customCost: t.custom.cost } : null;
      })(),
      worst: { label: s.label, hot: s.hot ?? null, values: s.values, customMs: s.custom.ms ?? null, genericMs: s.generic.ok ? s.generic.ms : null, genericTimedOut: !!cmp.genericTimedOut, ratio: cmp.ratio, deltaMs: cmp.deltaMs, customBuffers: s.custom.buffers ?? null, genericBuffers: s.generic.buffers ?? null, genericJit: s.generic.jit ?? null, genericJitOff: s.genericJitOff ?? null, triggersOff: !!s.triggersOff, autoIfFirst5: s.autoIfFirst5 ?? null },
      flaggedSets,
      // Paste into psql (on the same database) to see both plans for the worst value.
      repro: [
        `PREPARE p AS ${r.text.trim().replace(/;\s*$/, '')};`,
        `SET plan_cache_mode = force_custom_plan; EXPLAIN (ANALYZE, BUFFERS) EXECUTE p(${s.values.map((v, i) => literal(v, r.types[i])).join(', ')});`,
        `SET plan_cache_mode = force_generic_plan; EXPLAIN (ANALYZE, BUFFERS) EXECUTE p(${s.values.map((v, i) => literal(v, r.types[i])).join(', ')});`,
        'RESET plan_cache_mode; DEALLOCATE p;',
      ].join('\n'),
    })),
  };
  return { text: L.join('\n'), json };
}

// ---- main -----------------------------------------------------------------------------------------------------
async function main() {
  const started = new Date();
  if (O.summaryOnly) {
    const recs = readOut(O.out);
    if (!recs.size) fail(`nothing in ${O.out}`);
    let meta = null;
    try {
      meta = JSON.parse(fs.readFileSync(O.out.replace(/\.jsonl?$/, '') + '.meta.json', 'utf8'));
    } catch {}
    const { text, json } = summarize(recs, meta);
    fs.writeFileSync(O.summary, text + '\n');
    fs.writeFileSync(O.summary.replace(/\.txt$/, '') + '.json', JSON.stringify(json, null, 1) + '\n');
    console.log(text);
    return;
  }

  const loaded = loadStatements(O.statements);
  let list = loaded.list;
  if (O.only.length) list = list.filter((s) => O.only.some((x) => s.text.includes(x)));
  if (O.ids.length) list = list.filter((s) => O.ids.includes(s.id));
  // A sample: the texts whose ids (a hash of the text) sort first, so spread over the whole capture, the same every run.
  if (O.sample && list.length > O.sample) list = list.slice().sort((p, q2) => (p.id < q2.id ? -1 : 1)).slice(0, O.sample);
  if (list.length > O.limit) list = list.slice(0, O.limit);
  const hot = loadHot(O.hot, O.lists);
  const warnings = [];
  if (hot.missing) warnings.push(`no hot ids: ${O.hot} does not exist (only the base set is measured, with made-up ids that match no row)`);

  const prior = O.resume ? readOut(O.out) : new Map();
  const retry = new Set(['connection_error', 'internal_error']);
  const todo = list.filter((s) => !prior.has(s.id) || retry.has(prior.get(s.id).status));
  if (!O.resume) fs.writeFileSync(O.out, '');

  // The database: settings that shape plans, and whether this user may keep the planner's dump out of the server log.
  const c0 = await connect().catch((e) => fail(`cannot connect to ${O.host}:${O.port}/${O.db}: ${e.message}`));
  const info = (
    await c0.query(
      `SELECT version() AS version, current_setting('cpu_operator_cost')::float8 AS cpu_operator_cost,
              (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS superuser,
              current_setting('server_version') AS v, current_setting('jit') AS jit, current_setting('random_page_cost') AS rpc,
              current_setting('work_mem') AS work_mem, current_setting('effective_cache_size') AS ecs,
              current_setting('shared_buffers') AS sb, current_setting('plan_cache_mode') AS pcm,
              current_setting('max_parallel_workers_per_gather') AS par,
              current_setting('jit_above_cost')::float8 AS jit_above_cost, pg_jit_available() AS jit_available`,
    )
  ).rows[0];
  const stale = (
    await c0.query(
      `SELECT relname, n_live_tup FROM pg_stat_user_tables WHERE n_live_tup > 10000 AND last_analyze IS NULL AND last_autoanalyze IS NULL ORDER BY n_live_tup DESC LIMIT 10`,
    )
  ).rows;
  if (stale.length) warnings.push(`never analyzed (plans would be guesses): ${stale.map((r) => `${r.relname} (${r.n_live_tup})`).join(', ')}`);
  await classifyLists(c0, hot);
  await c0.end();
  const hotLists = hot.lists.filter((l) => !l.typical && (l.type === 'int' || ['user', 'room', 'agency'].includes(l.kind)));
  const typical = {};
  for (const l of hot.lists.filter((x) => x.typical && (x.type === 'int' || x.kind !== 'other'))) typical[`${l.type}:${l.kind}`] = [...new Set([...(typical[`${l.type}:${l.kind}`] ?? []), ...l.ids])];
  const hasKind = {};
  for (const l of hotLists) hasKind[`${l.type}:${l.kind}`] = true;
  const unknown = hot.lists.filter((l) => l.type === 'uuid' && l.kind === 'other').map((l) => l.name);
  if (unknown.length) warnings.push(`hot.json lists whose uuids are in none of users, rooms, agencies (not used): ${unknown.join(', ')}`);
  const missingIds = hot.lists.filter((l) => l.type === 'uuid' && l.kind !== 'other' && l.missing).map((l) => `${l.name} (${l.missing})`);
  if (missingIds.length) warnings.push(`hot.json ids not found in the database: ${missingIds.join(', ')}`);
  if (hot.ignored.length) warnings.push(`hot.json entries not used: ${hot.ignored.join(', ')}`);
  if (!hot.missing && !typical['uuid:user']) warnings.push('no typical people in hot.json (no cold*/ordinary* list of users): made-up ids, which match no row, stand in');
  const describe = (ls) => {
    const by = {};
    for (const l of ls) (by[`${l.type === 'int' ? 'int ' : ''}${l.kind}`] ??= []).push(l.name);
    return Object.entries(by).map(([k, names]) => `${k}: ${names.join(' ')}`).join('; ') || '—';
  };
  if (!info.superuser) warnings.push('not a superuser: the range table for the planning charge is estimated from the plan, not read from the planner');
  const capturedAt = O.capturedAt ?? fs.statSync(O.statements).mtimeMs;
  const ctx = {
    hotLists,
    typical,
    hasKind,
    pairs: hot.pairs.filter((p) => p.kind === 'user'),
    valueLists: hot.values,
    cap: O.cap,
    capturedAt,
    shiftMs: Date.now() - capturedAt,
    cpuOperatorCost: Number(info.cpu_operator_cost),
    superuser: !!info.superuser,
    jitOn: info.jit === 'on' && !!info.jit_available && Number(info.jit_above_cost) >= 0,
    jitAboveCost: Number(info.jit_above_cost),
  };
  const meta = {
    db: O.db,
    host: O.host,
    port: O.port,
    version: `PostgreSQL ${info.v}`,
    settings: `jit ${info.jit}${info.jit_available ? '' : ' (not available)'} above cost ${info.jit_above_cost}, random_page_cost ${info.rpc}, work_mem ${info.work_mem}, effective_cache_size ${info.ecs}, shared_buffers ${info.sb}, plan_cache_mode ${info.pcm}, max_parallel_workers_per_gather ${info.par}, cpu_operator_cost ${info.cpu_operator_cost}`,
    statements: O.statements,
    lines: loaded.lines,
    distinct: loaded.list.length,
    bad: loaded.bad,
    hot: hot.missing
      ? `${O.hot} (missing)`
      : `${O.hot}\n  hot lists, ${describe(hotLists)}\n  typical (base) lists, ${describe(hot.lists.filter((l) => l.typical))}\n  pairs: ${ctx.pairs.map((p) => p.name).join(' ') || '—'}; values for columns: ${hot.values.map((v) => v.column).join(' ') || '—'}`,
    capturedAt: new Date(capturedAt).toISOString(),
    started: started.toISOString(),
    workers: O.workers,
    warnings,
  };
  for (const w of warnings) log(`WARNING: ${w}`);
  log(`${todo.length} statement(s) to measure (${list.length} selected, ${loaded.list.length} distinct in ${O.statements}); ${O.workers} connection(s) to ${O.db}`);

  // Progress, and every finding as it is found.
  const records = prior;
  let done = 0;
  let flagged = 0;
  let lastLog = 0;
  const t0 = performance.now();
  const onRecord = (rec) => {
    fs.appendFileSync(O.out, JSON.stringify(rec) + '\n');
    records.set(rec.id, rec);
    done++;
    const worst = (rec.sets ?? []).map((s) => ({ s, c: compare(s.custom, s.generic) })).filter((x) => x.c.flagged).sort((p, q2) => q2.c.deltaMs - p.c.deltaMs)[0];
    if (worst) {
      flagged++;
      log(`FLAG [${rec.id}] +${fmtMs(worst.c.deltaMs)} ms ×${worst.c.ratio} at ${worst.s.label} (auto: ${rec.auto?.choice ?? '?'}) ${oneLine(rec.text, 110)}`);
    }
    const now = performance.now();
    if (now - lastLog > 15_000 || done === todo.length) {
      lastLog = now;
      const el = now - t0;
      log(`[${done}/${todo.length}] flagged ${flagged}; ${fmtDur(el)} elapsed, ~${fmtDur((el / done) * (todo.length - done))} left`);
    }
  };
  process.on('SIGINT', () => {
    if (stopping) process.exit(130);
    stopping = true;
    log('stopping after the statements being measured (Ctrl-C again to quit now); --resume continues');
  });
  const queue = todo.slice();
  const workers = Array.from({ length: Math.min(O.workers, Math.max(1, todo.length)) }, (_, i) => ({ id: i + 1, seq: 0, client: null, broken: false }));
  await Promise.all(workers.map((w) => runWorker(w, queue, ctx, onRecord)));
  meta.elapsedMs = Math.round(performance.now() - t0);
  if (fatal) warnings.push(`stopped early: ${fatal.message} (${queue.length} statements left; --resume continues)`);
  if (stopping) warnings.push(`stopped by Ctrl-C (${queue.length} statements left; --resume continues)`);
  fs.writeFileSync(O.out.replace(/\.jsonl?$/, '') + '.meta.json', JSON.stringify(meta, null, 1) + '\n');
  const { text, json } = summarize(records, meta);
  fs.writeFileSync(O.summary, text + '\n');
  fs.writeFileSync(O.summary.replace(/\.txt$/, '') + '.json', JSON.stringify(json, null, 1) + '\n');
  console.log(text);
  console.log(`\nper statement: ${O.out}\nsummary: ${O.summary} (and .json)`);
  if (fatal) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
