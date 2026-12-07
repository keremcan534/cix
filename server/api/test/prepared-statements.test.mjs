// Prepared statements (core.mjs PreparingClient): a text with values runs unnamed the first time and as a named
// statement after that, so Postgres parses and plans it once per connection instead of on every call (Dec 2026 load
// measurement: planning was four fifths of the database's time). The whole suite runs with them on.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { PLAN_PER_CALL, anyId, db, idsValue, statementName } from '../core.mjs';

describe('Hazır sorgular', () => {
  test('bir metin ilk kez adsız, ikinci kezden sonra hep aynı adla gider', () => {
    const text = `SELECT $1::int AS n -- ${Math.random()}`;
    assert.equal(statementName(text), null);
    const name = statementName(text);
    assert.match(name, /^s\d+$/);
    assert.equal(statementName(text), name);
    const other = `SELECT $1::text AS t -- ${Math.random()}`;
    statementName(other);
    assert.notEqual(statementName(other), name);
  });

  test('bağlantı aynı sorguyu bir kez hazırlar; sonuçlar aynı; değersiz sorgu adsız kalır', async () => {
    const c = await db.connect();
    try {
      const text = `SELECT $1::int + 1 AS n -- hazır ${Math.random()}`;
      for (let i = 1; i <= 7; i++) assert.equal((await c.query(text, [i])).rows[0].n, i + 1);
      const name = statementName(text);
      const prepared = (await c.query('SELECT name, statement FROM pg_prepared_statements')).rows;
      assert.deepEqual(prepared.filter((p) => p.name === name).map((p) => p.statement), [text]);
      // Several statements in one text (no values: the simple protocol) still run, and are never prepared.
      await c.query('SELECT 1; SELECT 2');
      assert.ok(!(await c.query('SELECT statement FROM pg_prepared_statements')).rows.some((p) => p.statement.includes('SELECT 2')));
      // A failing statement doesn't spoil the name: the next call runs it again.
      const bad = 'SELECT 1 / $1::int AS n';
      for (let i = 0; i < 2; i++) await assert.rejects(c.query(bad, [0]), /division by zero/);
      assert.equal((await c.query(bad, [1])).rows[0].n, 1);
    } finally {
      c.release();
    }
  });

  test('tek kişilik okuma dizi yerine tek değerle gider ve planı saklanır; birden çok kişi dizi ile', async () => {
    assert.equal(anyId('u.id', 1, ['a']), 'u.id = $1::uuid');
    assert.equal(anyId('u.id', 2, ['a', 'b']), 'u.id = ANY($2::uuid[])');
    assert.equal(idsValue(['a']), 'a');
    assert.deepEqual(idsValue(['a', 'b']), ['a', 'b']);
    const c = await db.connect();
    try {
      await c.query('CREATE TEMP TABLE one_id (id uuid PRIMARY KEY, n int NOT NULL)');
      await c.query('INSERT INTO one_id SELECT gen_random_uuid(), g FROM generate_series(1, 2000) g');
      await c.query('ANALYZE one_id');
      const ids = (await c.query('SELECT id FROM one_id ORDER BY n LIMIT 3')).rows.map((x) => x.id);
      const read = async (list) => (await c.query(`SELECT n FROM one_id WHERE ${anyId('id', 1, list)} ORDER BY n`, [idsValue(list)])).rows.map((x) => x.n);
      for (let i = 0; i < 8; i++) assert.deepEqual(await read([ids[i % 3]]), [(i % 3) + 1]);
      assert.deepEqual(await read(ids), [1, 2, 3]);
      assert.deepEqual(await read([ids[2], ids[0]]), [1, 3]);
      // With an array parameter Postgres would plan the one-id read on every call (it costs the array as ten ids).
      const plans = (await c.query("SELECT generic_plans FROM pg_prepared_statements WHERE statement LIKE '%FROM one_id WHERE id = $1::uuid%'")).rows;
      assert.equal(plans.length, 1);
      assert.ok(Number(plans[0].generic_plans) > 0, 'tek kişilik okumanın planı saklanmalı');
    } finally {
      await c.query('DROP TABLE IF EXISTS one_id').catch(() => {});
      c.release();
    }
  });

  test('her çağrıda planlanacak işaretli sorgu hiç hazırlanmaz; bağlantılarda JIT kapalı', async () => {
    const c = await db.connect();
    try {
      const text = `${PLAN_PER_CALL} SELECT $1::int * 2 AS n -- ${Math.random()}`;
      for (let i = 1; i <= 7; i++) assert.equal((await c.query(text, [i])).rows[0].n, i * 2);
      const named = (await c.query('SELECT statement FROM pg_prepared_statements')).rows.filter((p) => p.statement.includes('plan per call'));
      assert.deepEqual(named, []);
      // Postgres would otherwise compile a costly statement on every run (core.mjs pool options).
      assert.equal((await c.query('SHOW jit')).rows[0].jit, 'off');
    } finally {
      c.release();
    }
  });

  test('işlem içinde de çalışır: geri alınan işlemden sonra hazır sorgu yine kullanılır', async () => {
    const c = await db.connect();
    try {
      const text = `SELECT $1::text || '!' AS t -- işlem ${Math.random()}`;
      await c.query('BEGIN');
      assert.equal((await c.query(text, ['a'])).rows[0].t, 'a!');
      assert.equal((await c.query(text, ['b'])).rows[0].t, 'b!');
      await c.query('ROLLBACK');
      assert.equal((await c.query(text, ['c'])).rows[0].t, 'c!');
    } finally {
      c.release();
    }
  });
});

// The pool's idle connection would keep this file's process alive for its idle timeout.
after(() => db.end());
