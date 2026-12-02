// The database pool's limits (core.mjs PG_LIMITS): a request stuck behind a lock fails on its own with a 503 and a
// Turkish sentence instead of holding a connection until every route waits, and a connection that Postgres drops in
// the middle of a transaction fails that request only: the API process stays up.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { PG_LIMITS } from '../core.mjs';
import { rnd, startApi } from './harness.mjs';

const h = startApi({ PG_STATEMENT_TIMEOUT_MS: '2000' });
const { call, signUp } = h;

/** Runs `fn` while this test holds the account's users row locked (as a long transaction elsewhere would). */
async function whileLocked(userId, fn) {
  const c = await h.sql.connect();
  try {
    await c.query('BEGIN');
    await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [userId]);
    return await fn();
  } finally {
    await c.query('ROLLBACK').catch(() => {});
    c.release();
  }
}

/** The API's backend waiting for a lock in this database (the request behind the test's lock). */
async function waiting() {
  for (let i = 0; i < 100; i++) {
    const r = await h.sql.query("SELECT pid FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND pid <> pg_backend_pid()");
    if (r.rowCount) return r.rows[0].pid;
    await new Promise((res) => setTimeout(res, 20));
  }
  throw new Error('bekleyen istek yok');
}

describe('Veritabanı sınırları', () => {
  test('varsayılan sınırlar: bağlantı 10 sn, komut 60 sn, boşta işlem 60 sn', () => {
    assert.deepEqual(PG_LIMITS, { connect: 10_000, statement: 60_000, idleTx: 60_000, lock: 0 });
  });

  test('kilit arkasında bekleyen istek sonsuza dek takılmaz: 503 ve ne yapılacağını söyleyen cümle', async () => {
    const a = await signUp('Kilitli');
    const started = Date.now();
    const [st, j] = await whileLocked(a.user.id, async () => {
      const pending = call('POST', '/api/wallet/test-topup', { amount: 1000, ref: rnd(8) }, a.session);
      // Without a limit the request would wait for this lock; let it go after 8 s so the test ends either way.
      const late = new Promise((res) => setTimeout(() => res(null), 8000));
      return (await Promise.race([pending, late])) ?? (await pending);
    });
    assert.equal(st, 503, JSON.stringify(j));
    assert.match(j.error, /tekrar dene/);
    assert.ok(Date.now() - started < 6000, `${Date.now() - started} ms`);
    // Nothing moved; the same request again goes through.
    assert.equal((await call('GET', '/api/me', null, a.session))[1].user.coins, 0);
    assert.equal((await call('POST', '/api/wallet/test-topup', { amount: 1000, ref: rnd(8) }, a.session))[0], 200);
  });

  test('işlemin ortasında kopan bağlantı yalnız o isteği bozar, sunucu ayakta kalır', async () => {
    const a = await signUp('Kopan');
    const [st] = await whileLocked(a.user.id, async () => {
      const pending = call('POST', '/api/wallet/test-topup', { amount: 1000, ref: rnd(8) }, a.session).catch((e) => [0, { error: String(e) }]);
      const pid = await waiting();
      await h.sql.query('SELECT pg_terminate_backend($1)', [pid]);
      return pending;
    });
    assert.equal(st, 503);
    await new Promise((res) => setTimeout(res, 300));
    assert.equal(h.api.exitCode, null, 'API süreci kapanmadı');
    assert.equal((await call('GET', '/api/health'))[0], 200);
    assert.equal((await call('POST', '/api/wallet/test-topup', { amount: 1000, ref: rnd(8) }, a.session))[0], 200);
  });
});
