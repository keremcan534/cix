// Cilveli Mod in a busy room (cilve.mjs read): every phone in the room reads the values right after a gift, so the
// reads that come while one runs wait for it instead of each going to the database; a kept answer is given without
// looking the room up again; and a read that began before a change is never kept after it. The answer is kept long
// here (CILVE_CACHE_MS): what a test reads again comes from the kept answer unless a change dropped it. A table
// locked by the test holds a read still at a known statement.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ CILVE_CACHE_MS: '60000' });
const { call, signUp } = h;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The API's connections waiting for a lock, on a statement that reads `table`. */
async function waiting(table) {
  const r = await h.sql.query(
    "SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND wait_event_type = 'Lock' AND query ILIKE $1",
    [`%${table}%`],
  );
  return r.rows[0].n;
}
async function until(check, what, ms = 15_000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(25)) if (await check()) return;
  assert.fail(`beklenmedi: ${what}`);
}
/** Runs `fn` while `table` is locked against every read (released after, whatever happens). */
async function locked(table, fn) {
  const c = await h.sql.connect();
  try {
    await c.query('BEGIN');
    await c.query(`LOCK TABLE ${table} IN ACCESS EXCLUSIVE MODE`);
    return await fn();
  } finally {
    await c.query('ROLLBACK').catch(() => {});
    c.release();
  }
}

async function setUp(readers = 0) {
  const owner = await signUp('Kalabalık Oda Sahibi');
  const fan = await signUp('Kalabalık Hayran');
  const star = await signUp('Kalabalık Yıldız');
  const [st, j] = await call('POST', '/api/rooms', { title: 'Kalabalık Cilve' }, owner.session);
  assert.equal(st, 200, j.error);
  const room = j.room.id;
  assert.equal((await call('POST', '/api/wallet/test-topup', { amount: 10000, ref: rnd(6) }, fan.session))[0], 200);
  const [os, on] = await call('POST', '/api/rooms/cilve', { room, on: true }, owner.session);
  assert.equal(os, 200, on.error);
  const people = [];
  for (let i = 0; i < readers; i++) people.push(await signUp(`Dinleyici ${i}`));
  // One coin-10 gift to the star, in the room.
  const gift = async () => {
    const [gs, g] = await call('POST', '/api/gifts/send', { to: star.user.id, giftId: 'g1', count: 1, room, ref: rnd(6) }, fan.session);
    assert.equal(gs, 200, g.error);
  };
  const read = (s = fan.session) => call('GET', `/api/rooms/cilve?room=${room}`, null, s);
  return { owner, star, room, people, gift, read };
}

describe('Cilveli Mod kalabalık odada', () => {
  test('hediyeden sonra aynı anda okuyan telefonlar tek okumayı bekler; sonraki hediye yine hemen görünür', async () => {
    const { star, people, gift, read } = await setUp(6);
    // The gift drops the kept answer: the next reads go to the database.
    await gift();
    let reads;
    await locked('room_cilve', async () => {
      reads = people.map((p) => read(p.session));
      // The first read reaches the database and waits there…
      await until(async () => (await waiting('room_cilve')) >= 1, 'ilk okuma');
      // …and the others, which come meanwhile (each signs in first), wait for that read instead of their own.
      let most = 1;
      for (const end = Date.now() + 1_500; Date.now() < end && most < 2; await sleep(40)) most = Math.max(most, await waiting('room_cilve'));
      assert.equal(most, 1, 'aynı anda gelen okumalar veritabanına ayrı ayrı gitti');
    });
    for (const [st, r] of await Promise.all(reads)) {
      assert.equal(st, 200, r.error);
      assert.deepEqual(r.values, { [star.user.id]: 10 });
    }
    // A gift drops the kept answer at once: the next read has it.
    await gift();
    assert.deepEqual((await read())[1].values, { [star.user.id]: 20 });
  });

  test('saklanan cevap, oda yeniden aranmadan verilir', async () => {
    const { read } = await setUp();
    const [st, kept] = await read();
    assert.equal(st, 200, kept.error);
    await locked('rooms', async () => {
      const r = await Promise.race([read(), sleep(3_000).then(() => null)]);
      assert.ok(r, 'saklanan cevap için oda yeniden okundu');
      assert.equal(r[0], 200, r[1].error);
      assert.deepEqual(r[1].values, kept.values);
    });
  });

  test('bir değişiklikten önce başlamış okuma, değişiklikten sonra saklanmaz', async () => {
    const { owner, room, gift, read } = await setUp();
    await gift();
    let early;
    await locked('room_cilve_resets', async () => {
      // A read that found the mode on waits here for the gifts' sum…
      early = read();
      await until(async () => (await waiting('room_cilve_resets')) >= 1, 'okuma');
      // …while the owner turns the mode off (turning it off doesn't touch the resets).
      const [st, off] = await call('POST', '/api/rooms/cilve', { room, on: false }, owner.session);
      assert.equal(st, 200, off.error);
      assert.deepEqual([off.on, off.values], [false, {}]);
    });
    // It began before the change: its own answer may still say on.
    const [es, e] = await early;
    assert.equal(es, 200, e.error);
    const [, now] = await read();
    assert.deepEqual([now.on, now.values], [false, {}], 'kapatmadan önce başlamış okuma, kapandıktan sonra saklandı');
  });

  test('oda kimliği: LiveKit adı da olur; geçersiz 400, olmayan oda 404, oturumsuz 401', async () => {
    const { room, read } = await setUp();
    const s = (await signUp('Okuyan')).session;
    const [ls, lj] = await call('GET', `/api/rooms/cilve?room=oda-${room}`, null, s);
    assert.equal(ls, 200, lj.error);
    assert.equal(lj.on, true);
    assert.equal((await read())[0], 200);
    assert.equal((await call('GET', '/api/rooms/cilve?room=yok', null, s))[0], 400);
    assert.equal((await call('GET', '/api/rooms/cilve', null, s))[0], 400);
    const [ns, nj] = await call('GET', `/api/rooms/cilve?room=${crypto.randomUUID()}`, null, s);
    assert.equal(ns, 404);
    assert.equal(nj.error, 'Oda bulunamadı');
    assert.equal((await call('GET', `/api/rooms/cilve?room=${room}`, null, null))[0], 401);
  });
});
