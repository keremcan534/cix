// Shared test setup: each test file gets an empty database and its own API process on it, talks to it over
// HTTP, then drops the database.
//   PGHOST=127.0.0.1 PGPORT=5432 POSTGRES_USER=postgres POSTGRES_PASSWORD=… npm test
import { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import net from 'node:net';
import path from 'node:path';
import pg from 'pg';

import { MONEY_CHECKS, checkMoney, describeMoney } from '../money-check.mjs';

const PG = { host: process.env.PGHOST ?? '127.0.0.1', port: Number(process.env.PGPORT ?? 5432), user: process.env.POSTGRES_USER ?? 'postgres', password: process.env.POSTGRES_PASSWORD ?? '' };

// Node 26's fetch (v26.7.0, undici 8.9.0) sometimes leaves a request queued on an idle keep-alive connection unsent
// until the event loop wakes for something else: 0.5 s to over 60 s on Windows with a request every 100 ms (Node 22
// and 24 never do; a fetch loop against a bare http server shows it). A test process waits on little else, so the
// next wake was often the pg pool's 10 s idle timer: money-check.test.mjs's 5 s wait for the health warning to clear
// timed out. A no-op tick wakes the loop every 20 ms; unref'd, it keeps nothing open.
setInterval(() => {}, 20).unref();

/**
 * A number from 0 to 1999 no other running test file has; the API's port is 17000 + it. The process id alone is not
 * enough: in a full run on GitHub two files running at once had ids 2000 apart, and the second API could not listen
 * (EADDRINUSE). A held port (30000 + the number) says it is taken, and goes free with the process.
 */
export async function takeSlot(from = process.pid) {
  for (let i = 0; i < 2000; i++) {
    const slot = (from + i) % 2000;
    const held = await new Promise((resolve) => {
      const lock = net.createServer();
      lock.once('error', () => resolve(false));
      lock.listen(30000 + slot, '127.0.0.1', () => resolve(true));
      lock.unref();
    });
    if (held) return slot;
  }
  throw new Error('no free port for the test API');
}
const SLOT = await takeSlot();

/**
 * Registers before/after hooks that start the API with `extraEnv` on a fresh database. Returns helpers;
 * `sql` (a pool on the test database) and `logs` (the API's stdout lines) fill in once it is up. Development
 * sign-in is on unless `extraEnv` sets ALLOW_DEV_AUTH; a value of undefined leaves a variable unset.
 *
 * After the file's tests the API stops and the money checks (money-check.mjs) run on what the tests left: every
 * test is also a test that no coin or diamond was lost, made up or moved without its ledger row. A file that writes
 * wallet tables itself on purpose passes `{ moneyCheck: 'why' }`, which skips them all, or `{ moneyCheck: { skip:
 * ['gifts'], why } }` for some.
 */
export function startApi(extraEnv = {}, { moneyCheck = true } = {}) {
  const skip = new Set(moneyCheck === true ? [] : typeof moneyCheck === 'object' ? moneyCheck.skip : Object.keys(MONEY_CHECKS));
  const DB = `similar_test_${process.pid}`;
  const PORT = 17000 + SLOT;
  const base = `http://127.0.0.1:${PORT}`;
  const h = { base, sql: null, logs: [], api: null };
  let over = false;

  before(async () => {
    const root = new pg.Client({ ...PG, database: 'postgres' });
    await root.connect();
    await root.query(`CREATE DATABASE ${DB}`);
    await root.end();
    h.sql = new pg.Pool({ ...PG, database: DB });
    // Once the file's tests are over, the DROP DATABASE below may end a connection the pool has let go of but Postgres
    // hasn't closed yet: that is no failure. Before that, a lost connection is (thrown, as with no listener), except an
    // idle one Postgres ended (57P01): on a busy CI machine that came after a test had finished, as an uncaught error
    // failing the whole file. A test whose own query lost its connection still fails on that query.
    h.sql.on('connect', (client) =>
      client.on('error', (e) => {
        if (over) return;
        if (e.code === '57P01') return console.error('test pool: idle connection ended by Postgres', e.message);
        throw e;
      }),
    );
    h.sql.on('error', (e) => {
      if (!over && e.code !== '57P01') throw e;
    });
    const env = {
      ...process.env,
      PGHOST: PG.host,
      PGPORT: String(PG.port),
      POSTGRES_USER: PG.user,
      POSTGRES_PASSWORD: PG.password,
      POSTGRES_DB: DB,
      LIVEKIT_KEYS: 'testkey: testsecret',
      API_PORT: String(PORT),
      ALLOW_TEST_TOPUP: '1',
      RATE_AUTH: '100000',
      RATE_ALL: '100000',
      RATE_SEND: '100000',
      LOG_REQUESTS: '0',
      // Boards read fresh after each gift (gifts.mjs keeps them RANKINGS_CACHE_MS); test/rankings-cache.test.mjs keeps them.
      RANKINGS_CACHE_MS: '0',
      // An Oda katkı board (room-contrib.mjs) too; test/rankings-cache.test.mjs keeps it.
      ROOM_CONTRIB_CACHE_MS: '0',
      // Every "read the room again" packet at once (live.mjs announceRoom merges a room's within 3 s);
      // test/room-announce.test.mjs runs the window.
      ROOM_PACKET_MS: '0',
      // An agency's rate this week for its streamers (agency-levels.mjs memberCommission): tests read it fresh.
      AGENCY_RATE_CACHE_MS: '0',
      // Aile's minute count (family-admin.mjs) every second, so a list shows a new gift or member soon.
      FAMILY_SWEEP_MS: '1000',
      PUSH_ENABLED: '0',
      // The owners' one-time shop move (shop-items.mjs ownerShopMoves) would take fr-neon, which tests sell, off the shelf.
      SHOP_OWNER_MOVES: '0',
      // The owners' 18 voice waves (shop-items.mjs ownerShopWaves): every test's shop starts as the app's; shop-waves.test.mjs adds them.
      SHOP_OWNER_WAVES: '0',
      // The panel's words are translated when a test asks (auto-words.mjs); auto-words.test.mjs runs the clock.
      AUTO_WORDS_POLL_MS: '3600000',
      // The app's sticker packs start "Yakında" (emoji.mjs); the tests buy them, so they are sold here. emoji.test.mjs
      // checks the default.
      PACKS_SOON: '0',
      // Gizlilik is a VIP / Rütbe right (privacy.mjs); the tests set those choices freely. privacy-perks.test.mjs checks it.
      PRIVACY_PERKS: '0',
      // The daily spend limit is off by default (spend-limit.mjs SPEND_LIMITS); the tests check it working. spend-limit.test.mjs checks the default.
      SPEND_LIMITS: '1',
      // Kimler ulaşabilir's message and call choices are off by default (privacy.mjs REACH_CHOICES); the tests check them working.
      REACH_CHOICES: '1',
      ALLOW_DEV_AUTH: '1',
      // "Hesabı sil" erases at once here: the tests check what an erasure takes away. account-wait.test.mjs runs the
      // live 7 days (account-wait.mjs).
      ACCOUNT_DELETE_DAYS: '0',
      // Diamond locks are off on the live app (owners, 11 Dec 2026); the tests keep the old 7 / 1 days, so the lock and
      // refund machinery stays covered. A test sets LOCK_DAYS_STORE '0' to see the live behaviour.
      LOCK_DAYS_STORE: '7',
      LOCK_DAYS_JETON: '1',
      // The storage is a stand-in address in most tests: an uploaded file isn't looked up there (media.mjs).
      UPLOAD_VERIFY: '0',
      // The test server tops admins up (test-admin.mjs); the tests' admins keep their own balances and levels.
      // test/test-admin.test.mjs turns it on.
      TEST_ADMIN_MAX: '0',
      // Everything in the shop is sold (catalog.mjs SHOP_PAUSED): the tests buy Işıltı as their cheap item.
      // test/shop-paused.test.mjs runs the default.
      SHOP_PAUSED: '',
      // No gift starts as "Yakında" (catalog.mjs GIFTS_SOON): the bond tests ask for every kind. gift-soon.test.mjs
      // runs with the real ones.
      GIFTS_SOON: '',
      // The Abonelik's renewal check (vip.mjs) runs on its own only where a test sets it.
      VIP_RECHECK_MIN: '0',
      // The VIP set's 30 bag items (vip-set.mjs) are added only where a test turns it on (test/vip-set.test.mjs).
      VIP_SET: '0',
      // The 30 moving voice waves (anim-waves.mjs) likewise (test/anim-waves.test.mjs).
      ANIM_WAVES: '0',
      RANK_WAVES: '0',
      // The team's ten Rütbe gifts (rank-gift-seed.mjs) likewise: every test's gift list starts empty (test/rank-gift-seed.test.mjs).
      RANK_GIFTS: '0',
      // Opening a room needs Cömertlik Lv.10 (rooms.mjs mayOpenRoom); the tests open rooms with new accounts.
      // room-open-gate.test.mjs runs it on.
      ROOM_OPEN_GATE: '0',
      // İlişki's nightly losses (relationship-decay.mjs) run only where a test turns them on (relationship-decay.test.mjs).
      REL_DECAY_MS: '0',
      // Çift onay (live-settings.mjs) is off by default since 13 Dec 2026; the tests of other features save settings
      // freely. test/finance-guard.test.mjs turns it on (FINANCE_TWO_PERSON=1). The payouts' two-person rules (Para çekme,
      // ajans ödemeleri) are off by default too; the tests keep them on, as the money flows were written for them.
      FINANCE_TWO_PERSON: '0',
      WITHDRAW_TWO_PERSON: '1',
      AGENCY_TWO_PERSON: '1',
      // The finance sweep (finance-guard.mjs) runs only where a test calls it.
      FINANCE_SWEEP_MS: '0',
      ...extraEnv,
    };
    // PUBLIC_URL 'self': the address phones open stored files at is this API's own (core.mjs servedFiles).
    if (env.PUBLIC_URL === 'self') env.PUBLIC_URL = base;
    for (const k of Object.keys(env)) if (env[k] === undefined || env[k] === null) delete env[k];
    h.env = env;
    await run();
  });

  /** Starts the API process; resolves once it listens. */
  async function run() {
    const from = h.logs.length;
    h.api = spawn(process.execPath, [path.join(import.meta.dirname, '..', 'index.mjs')], { env: h.env, stdio: ['ignore', 'pipe', 'inherit'] });
    let buf = '';
    h.api.stdout.on('data', (d) => {
      buf += String(d);
      const lines = buf.split('\n');
      buf = lines.pop();
      h.logs.push(...lines);
    });
    await new Promise((resolve, reject) => {
      const t = setInterval(() => h.logs.slice(from).some((l) => l.includes('api on')) && (clearInterval(t), resolve()), 20);
      h.api.on('exit', (code) => (clearInterval(t), reject(new Error(`api exited ${code}`))));
    });
  }

  /** Stops the API (the reset job runs with it stopped: reset-data.mjs); h.restart() starts it again. */
  h.stop = async () => {
    if (h.api.exitCode !== null || h.api.signalCode !== null) return;
    const exited = new Promise((r) => h.api.once('exit', r));
    h.api.kill();
    await exited;
  };
  /** Stops the API and starts it again on the same database, as a deploy does in the middle of things. */
  h.restart = async () => {
    await h.stop();
    await run();
  };

  after(async () => {
    let problems = [];
    try {
      if (h.api && h.api.exitCode === null) {
        const exited = new Promise((r) => h.api.once('exit', r));
        h.api.kill();
        await Promise.race([exited, new Promise((r) => setTimeout(r, 5000))]);
      }
      const only = Object.keys(MONEY_CHECKS).filter((k) => !skip.has(k));
      if (only.length && h.sql) problems = await checkMoney(h.sql, { only });
      // The hourly run's form of the history checks (money-check.mjs `after`) over all the same rows agrees too.
      const recent = only.filter((k) => MONEY_CHECKS[k].recent);
      if (!problems.length && recent.length && h.sql) problems = await checkMoney(h.sql, { only: recent, after: new Date(0) });
    } finally {
      over = true;
      await h.sql?.end();
      const root = new pg.Client({ ...PG, database: 'postgres' });
      await root.connect();
      await root.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
      await root.end();
    }
    assert.deepEqual(problems, [], `para denetimi:\n${describeMoney(problems)}`);
  });

  /** [status, json] of one request. */
  h.call = async (method, p, body, session, headers = {}) => {
    const r = await fetch(base + p, {
      method,
      headers: { 'content-type': 'application/json', ...(session ? { authorization: `Bearer ${session}` } : {}), ...headers },
      body: body === undefined || body === null ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    return [r.status, await r.json()];
  };

  /** A new development account. */
  h.signUp = async (name = `Test ${rnd(2)}`, deviceKey = rnd(24)) => {
    const [st, j] = await h.call('POST', '/api/auth/dev', { deviceKey, name });
    assert.equal(st, 200, j.error);
    return { ...j, deviceKey };
  };

  /** A new account past the sign-up form, a member: without it nobody is in a list or a count (core.mjs unfinishedSql). */
  h.member = async (...args) => {
    const a = await h.signUp(...args);
    await h.sql.query("UPDATE users SET birth_date = '1995-01-01' WHERE id = $1", [a.user.id]);
    return a;
  };

  /** An account made straight in the database, with a session (for servers without development sign-in). */
  h.account = async (name = `Test ${rnd(2)}`, role = 'user') => {
    const u = (await h.sql.query('INSERT INTO users (name, role) VALUES ($1, $2) RETURNING *', [name, role])).rows[0];
    const session = crypto.randomBytes(32).toString('base64url');
    await h.sql.query("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + interval '1 day')", [crypto.createHash('sha256').update(session).digest('hex'), u.id]);
    return { user: { id: u.id, name: u.name }, session };
  };

  /**
   * Canlı ayarlar changed as staff change them (an admin account made once), e.g. { family_found_min_level: 0 }. A
   * critical finance change (live-settings.mjs çift onay) is proposed by the first admin and approved by a second
   * one saving the same change, as two staff members would.
   */
  let liveAdmin = null;
  let liveAdmin2 = null;
  h.setLive = async (changes) => {
    liveAdmin ??= await h.account('Ayar Yöneticisi', 'admin');
    const [st, view] = await h.call('GET', '/api/admin/live-settings', null, liveAdmin.session);
    assert.equal(st, 200, view.error);
    const body = { changes, reason: 'Test ayarı', baseV: view.v, confirm: true };
    let [st2, j] = await h.call('POST', '/api/admin/live-settings', body, liveAdmin.session);
    if (st2 === 409 && j.code === 'approval_needed') {
      liveAdmin2 ??= await h.account('İkinci Ayar Yöneticisi', 'admin');
      [st2, j] = await h.call('POST', '/api/admin/live-settings', body, liveAdmin2.session);
    }
    assert.equal(st2, 200, j.error);
    return j;
  };
  /** Aile's founding conditions off (fresh test accounts are new and level 0), as most family tests want. */
  h.easyFamilies = () => h.setLive({ family_found_min_level: 0, family_found_min_days: 0 });

  /**
   * A starting balance outside any flow, booked the way wallet.mjs books one so the money checks hold: the balance,
   * the ledger row and, for coins, a coin lot (`channel`, `lockHours`). h.debit takes coins (oldest lots first) or
   * diamonds the same way. Both return the new balance. `ref` and `detail` (merged into the row's detail): for a row
   * a test writes in place of a flow's own leg, e.g. the diamonds a withdrawal it inserts took (money-check.mjs
   * withdrawals, bonds).
   */
  h.credit = (userId, amount, { currency = 'coin', channel = 'test', lockHours = 0, reason = 'Test hazırlığı', ref, detail } = {}) => book(userId, currency, amount, { channel, lockHours, reason, ref, detail });
  h.debit = (userId, amount, { currency = 'coin', reason = 'Test hazırlığı', ref, detail } = {}) => book(userId, currency, -amount, { reason, ref, detail });
  async function book(userId, currency, amount, { channel = 'test', lockHours = 0, reason, ref = `test-${rnd(8)}`, detail = {} }) {
    assert.ok(Number.isSafeInteger(amount) && amount !== 0, 'tutar');
    const col = { coin: 'coins', diamond: 'diamonds', game: 'game_coins' }[currency];
    const c = await h.sql.connect();
    try {
      await c.query('BEGIN');
      await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [userId]);
      const lots = [];
      if (currency === 'coin' && amount > 0) {
        const r = await c.query('INSERT INTO coin_lots (user_id, channel, amount, remaining, lock_hours, ref) VALUES ($1, $2, $3, $3, $4, $5) RETURNING id', [userId, channel, amount, lockHours, ref]);
        lots.push({ lot: Number(r.rows[0].id), channel, amount, lockHours });
      } else if (currency === 'coin') {
        let left = -amount;
        for (const l of (await c.query('SELECT id, channel, remaining, lock_hours FROM coin_lots WHERE user_id = $1 AND remaining > 0 ORDER BY id FOR UPDATE', [userId])).rows) {
          if (!left) break;
          const take = Math.min(left, Number(l.remaining));
          await c.query('UPDATE coin_lots SET remaining = remaining - $2 WHERE id = $1', [l.id, take]);
          lots.push({ lot: Number(l.id), channel: l.channel, amount: take, lockHours: l.lock_hours });
          left -= take;
        }
        assert.equal(left, 0, 'jeton partileri yetmiyor');
      }
      const b = (await c.query(`UPDATE users SET ${col} = ${col} + $2 WHERE id = $1 RETURNING ${col} AS b`, [userId, amount])).rows[0].b;
      const channels = new Set(lots.map((l) => l.channel));
      await c.query('INSERT INTO ledger (user_id, currency, amount, balance, reason, ref, channel, detail) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [
        userId,
        currency,
        amount,
        b,
        reason,
        ref,
        channels.size ? (channels.size === 1 ? lots[0].channel : 'mixed') : null,
        JSON.stringify({ ...detail, ...(lots.length ? { lots } : {}) }),
      ]);
      await c.query('COMMIT');
      return Number(b);
    } catch (e) {
      await c.query('ROLLBACK');
      throw e;
    } finally {
      c.release();
    }
  }

  /** Waits for a line of the API's output that matches `re`, from line `from` on. */
  h.waitLog = async (re, from = 0, ms = 3000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const line = h.logs.slice(from).find((l) => re.test(l));
      if (line) return line;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error(`no log line matching ${re}`);
  };

  return h;
}

// Short values (n ≤ 3) end up in visible text (room titles, names): digits only, since a hex pair can spell a handle
// the contact filter refuses ("fb…", "dc…", "face"). Longer ones are ids and refs and stay hex.
export const rnd = (n = 12) =>
  n <= 3 ? Array.from(crypto.randomBytes(n * 2), (b) => String(b % 10)).join('') : crypto.randomBytes(n).toString('hex');
export const tokenOf = (t) => JSON.parse(Buffer.from(t.split('.')[1], 'base64url'));
