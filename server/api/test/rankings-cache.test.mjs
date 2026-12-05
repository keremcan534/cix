// Sıralama under load (gifts.mjs topBoard, docs/YUK_TESTI.md): a board is read once and kept RANKINGS_CACHE_MS, so
// hundreds of people opening it at once share one query; after that it shows the gifts sent meanwhile. A room's Katkı
// board (room-contrib.mjs) is kept too, and a gift paid in the room goes onto it at once instead of a new read.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { ROOM_ANIMS, animOnSale } from '../catalog.mjs';
import { rnd, startApi } from './harness.mjs';

// Sıralama › Oda XP (room-xp.mjs) is kept as long; a room's Katkı board (room-contrib.mjs) as ROOM_CONTRIB_CACHE_MS.
const h = startApi({ RANKINGS_CACHE_MS: '1500', ROOM_CONTRIB_CACHE_MS: '60000' });
const ok = async (p) => {
  const [st, j] = await p;
  assert.equal(st, 200, j.error);
  return j;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** A gift in a server room. */
const giftIn = (room, from, to, giftId = 'g1') => ok(h.call('POST', '/api/gifts/send', { to: to.user.id, giftId, count: 1, room, ref: rnd(8) }, from.session));
/** A Katkı board as a new read would rank it today: [id, points], most first, then whoever gave or got first. */
const truth = async (room, col) =>
  (
    await h.sql.query(
      `SELECT g.${col} AS who, sum(g.total)::int AS score FROM gift_events g
        WHERE g.room = ANY($1::text[]) AND g.created_at >= date_trunc('day', now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul'
        GROUP BY g.${col} HAVING sum(g.total) > 0 ORDER BY 2 DESC, min(g.created_at), 1`,
      [[room, `oda-${room}`]],
    )
  ).rows.map((x) => [x.who, x.score]);

describe('Sıralama önbelleği', () => {
  test('pano bir kez okunur, süresi dolunca yeni hediyeleri gösterir', async () => {
    const a = await h.signUp('Cömert');
    const b = await h.signUp('Alan');
    await ok(h.call('POST', '/api/wallet/test-topup', { amount: 10000, ref: rnd(8) }, a.session));
    const board = () => ok(h.call('GET', '/api/rankings?board=wealth&period=day', null, b.session)).then((j) => j.rows);
    assert.deepEqual(await board(), []);
    await ok(h.call('POST', '/api/gifts/send', { to: b.user.id, giftId: 'g6', count: 1, ref: rnd(8) }, a.session));
    // Within the kept time: the board read before the gift, for everyone.
    assert.deepEqual(await board(), []);
    await sleep(1700);
    const rows = await board();
    assert.equal(rows[0]?.user.id, a.user.id);
    assert.equal(rows[0]?.score, 1999);
  });

  test('Oda XP: dönemin toplamı bir kez okunur, engel her bakana ayrı uygulanır', async () => {
    const a = await h.signUp('Veren');
    const owner = await h.signUp('Oda Sahibi');
    const viewer = await h.signUp('Bakan');
    const blocker = await h.signUp('Engelleyen');
    await ok(h.call('POST', '/api/wallet/test-topup', { amount: 10000, ref: rnd(8) }, a.session));
    const room = (await ok(h.call('POST', '/api/rooms', { title: 'XP Odası' }, owner.session))).room.id;
    await ok(h.call('POST', '/api/block', { to: owner.user.id }, blocker.session));
    const board = (s) => ok(h.call('GET', '/api/rankings/room-xp?period=day', null, s.session)).then((j) => j.rows.map((r) => [r.room.id, r.score]));
    await ok(h.call('POST', '/api/gifts/send', { to: owner.user.id, giftId: 'g1', count: 1, room, ref: rnd(8) }, a.session));
    assert.deepEqual(await board(viewer), [[room, 10]]);
    // The same kept sum, without the room whose owner I blocked.
    assert.deepEqual(await board(blocker), []);
    await ok(h.call('POST', '/api/gifts/send', { to: owner.user.id, giftId: 'g1', count: 1, room, ref: rnd(8) }, a.session));
    assert.deepEqual(await board(viewer), [[room, 10]]);
    await sleep(1700);
    assert.deepEqual(await board(viewer), [[room, 20]]);
    assert.deepEqual(await board(blocker), []);
  });

  test('Oda katkı panosu herkese bir kez okunur; odadaki yeni hediye yeniden okunmadan panoya eklenir', async () => {
    const a = await h.signUp('Katkıcı');
    const owner = await h.signUp('Katkı Sahibi');
    const viewer = await h.signUp('İzleyen');
    await ok(h.call('POST', '/api/wallet/test-topup', { amount: 10000, ref: rnd(8) }, a.session));
    const room = (await ok(h.call('POST', '/api/rooms', { title: 'Katkı Odası' }, owner.session))).room.id;
    const board = (s) => ok(h.call('GET', `/api/rooms/contrib?room=${room}&side=sent&period=day`, null, s.session));
    const gift = (from) => giftIn(room, from, owner);
    await gift(a);
    const first = await board(viewer);
    assert.deepEqual(first.rows.map((r) => [r.rank, r.user.name, r.score]), [[1, 'Katkıcı', 10]]);
    assert.deepEqual(first.me, { rank: null, score: 0 });
    // Kept: a name changed since is not read again, and my own place comes from the same read.
    await ok(h.call('PATCH', '/api/me', { name: 'Yeni Katkıcı' }, a.session));
    const kept = await board(a);
    assert.deepEqual(kept.rows.map((r) => [r.rank, r.user.name, r.score]), [[1, 'Katkıcı', 10]]);
    assert.deepEqual(kept.me, { rank: 1, score: 10 });
    // A gift in the room goes onto the kept board at once: everyone sees it, with no new read (the name is the read's).
    await gift(a);
    const after = await board(viewer);
    assert.deepEqual(after.rows.map((r) => [r.rank, r.user.name, r.score]), [[1, 'Katkıcı', 20]]);
    assert.equal(after.since, first.since);
    // Someone new comes in with their name, below whoever has as many points and gave first, and moves up past them.
    const b = await h.signUp('Yeni Gelen');
    await ok(h.call('POST', '/api/wallet/test-topup', { amount: 1000, ref: rnd(8) }, b.session));
    await gift(b);
    await gift(b);
    assert.deepEqual((await board(viewer)).rows.map((r) => [r.rank, r.user.name, r.score]), [[1, 'Katkıcı', 20], [2, 'Yeni Gelen', 20]]);
    await gift(b);
    const mine = await board(b);
    assert.deepEqual(mine.rows.map((r) => [r.rank, r.user.name, r.score]), [[1, 'Yeni Gelen', 30], [2, 'Katkıcı', 20]]);
    assert.deepEqual(mine.me, { rank: 1, score: 30 });
    // In the order a new read would give.
    assert.deepEqual(mine.rows.map((r) => [r.user.id, r.score]), await truth(room, 'sender'));
  });

  test('Oda katkı panosu: okunurken gönderilen hediyeler bir kez sayılır', async () => {
    const owner = await h.signUp('Yoğun Oda Sahibi');
    const givers = [];
    for (let i = 0; i < 4; i++) {
      const g = await h.signUp(`Yoğun Veren ${i + 1}`);
      await ok(h.call('POST', '/api/wallet/test-topup', { amount: 10000, ref: rnd(8) }, g.session));
      givers.push(g);
    }
    const room = (await ok(h.call('POST', '/api/rooms', { title: 'Yoğun Oda' }, owner.session))).room.id;
    const read = (side) => ok(h.call('GET', `/api/rooms/contrib?room=${room}&side=${side}&period=day`, null, owner.session));
    // Reads and gifts at once: a gift paid while a board is read is in that read or goes on after it, never both.
    for (let round = 0; round < 5; round++) {
      await Promise.all([
        read('sent'),
        read('received'),
        ...givers.map((g) => giftIn(room, g, owner)),
        read('sent'),
        ...givers.map((g) => giftIn(room, g, owner, 'g4')),
        read('received'),
      ]);
    }
    assert.deepEqual((await read('sent')).rows.map((r) => [r.user.id, r.score]), await truth(room, 'sender'));
    assert.deepEqual((await read('received')).rows.map((r) => [r.user.id, r.score]), await truth(room, 'recipient'));
  });

  test('Oda katkı panosu: Yankı tarafı, çanta hediyesi ve animasyon', async () => {
    const a = await h.signUp('Veren Ali');
    const owner = await h.signUp('Odanın Sahibi');
    const guest = await h.signUp('Misafir');
    await ok(h.call('POST', '/api/wallet/test-topup', { amount: 10000, ref: rnd(8) }, a.session));
    const room = (await ok(h.call('POST', '/api/rooms', { title: 'Yankı Odası' }, owner.session))).room.id;
    const got = (s) => ok(h.call('GET', `/api/rooms/contrib?room=${room}&side=received&period=day`, null, s.session));
    const named = (j) => j.rows.map((r) => [r.rank, r.user.name, r.score]);
    await giftIn(room, a, owner);
    assert.deepEqual(named(await got(a)), [[1, 'Odanın Sahibi', 10]]);
    // A gift to someone already in it: added in place (the owner's new name waits for the next read).
    await ok(h.call('PATCH', '/api/me', { name: 'Sahibin Yeni Adı' }, owner.session));
    await giftIn(room, a, owner);
    assert.deepEqual(named(await got(a)), [[1, 'Odanın Sahibi', 20]]);
    // A room animation counts on no board: the kept one stays.
    const anim = [...ROOM_ANIMS.values()].filter((x) => animOnSale(x)).sort((x, y) => x.price - y.price)[0];
    await ok(h.call('POST', '/api/rooms/animation', { room, animationId: anim.id, ref: rnd(8) }, a.session));
    assert.deepEqual(named(await got(a)), [[1, 'Odanın Sahibi', 20]]);
    // Someone new would enter the first 50 here with no name known: the board is read again, with today's names.
    await giftIn(room, a, guest);
    assert.deepEqual(named(await got(a)), [[1, 'Sahibin Yeni Adı', 20], [2, 'Misafir', 10]]);

    // A Çantam send in the room (backpack.mjs) goes onto the kept boards too, at the bag's value.
    const sent = (s) => ok(h.call('GET', `/api/rooms/contrib?room=${room}&side=sent&period=day`, null, s.session));
    const k = await h.signUp('Çantalı');
    const friend = await h.signUp('Çantalı arkadaşı');
    await h.sql.query(
      `INSERT INTO calls (kind, mode, caller, callee, price, status, ref, created_at, started_at, ended_at, minutes, coins)
       VALUES ('call', 'video', $1, $2, 0, 'ended', $3, now() - interval '5 minutes', now() - interval '5 minutes', now() - interval '3 minutes', 0, 0)`,
      [k.user.id, friend.user.id, rnd(6)],
    );
    const bag = (await ok(h.call('POST', '/api/me/call-task/claim', {}, k.session))).backpack;
    assert.equal(bag?.count, 1, 'çantada bir hediye');
    assert.deepEqual(named(await sent(a)), [[1, 'Veren Ali', 30]]);
    const before = named(await got(a));
    await ok(h.call('POST', '/api/backpack/send', { to: owner.user.id, giftId: bag.giftId, count: 1, room, ref: rnd(8) }, k.session));
    const value = Number((await h.sql.query('SELECT total FROM gift_events WHERE sender = $1', [k.user.id])).rows[0].total);
    assert.ok(value > 0);
    // Most points first; on a tie whoever gave first (Ali).
    const order = [['Veren Ali', 30], ['Çantalı', value]].sort((x, y) => y[1] - x[1]);
    assert.deepEqual(named(await sent(a)), order.map(([name, score], i) => [i + 1, name, score]));
    assert.deepEqual(named(await got(a)), [[1, before[0][1], before[0][2] + value], before[1]]);
    // In the order a new read would give.
    assert.deepEqual((await sent(a)).rows.map((r) => [r.user.id, r.score]), await truth(room, 'sender'));
    assert.deepEqual((await got(a)).rows.map((r) => [r.user.id, r.score]), await truth(room, 'recipient'));
  });

  test('Oda katkı panosu: hediye, dönemini kendi zamanından bulur', async () => {
    // The board module in this process, on the test's database: a board kept here hears only the gifts told to it
    // below, each with the time its gift event would have (created_at, µs). A gift event's time is when its
    // transaction began, so one begun just before the day (hour, week) turned can be told after the new day's board
    // was read; the clock at that moment is no guide.
    const { POSTGRES_DB, PGHOST, PGPORT, POSTGRES_USER, POSTGRES_PASSWORD } = h.env;
    Object.assign(process.env, { POSTGRES_DB, PGHOST, PGPORT, POSTGRES_USER, POSTGRES_PASSWORD, ROOM_CONTRIB_CACHE_MS: '600000' });
    const { roomContrib, noteRoomGift } = await import('../room-contrib.mjs');
    const { db } = await import('../core.mjs');
    try {
      const a = await h.signUp('Sınırda Veren');
      const owner = await h.signUp('Sınır Odası Sahibi');
      await ok(h.call('POST', '/api/wallet/test-topup', { amount: 1000, ref: rnd(8) }, a.session));
      const room = (await ok(h.call('POST', '/api/rooms', { title: 'Sınır Odası' }, owner.session))).room.id;
      const score = async () => (await roomContrib(room, 'sent', 'day', a.user.id)).me.score;
      const day = (
        await h.sql.query(
          `SELECT (extract(epoch FROM d AT TIME ZONE 'Europe/Istanbul') * 1000000)::bigint AS since,
                  (extract(epoch FROM (d + interval '1 day') AT TIME ZONE 'Europe/Istanbul') * 1000000)::bigint AS until
             FROM (SELECT date_trunc('day', now() AT TIME ZONE 'Europe/Istanbul') AS d) x`,
        )
      ).rows[0];
      const [since, until] = [Number(day.since), Number(day.until)];
      let id = 0;
      const tell = (at, total) => noteRoomGift(room, { eventId: --id, at, from: { id: a.user.id, name: 'Sınırda Veren', avatarUrl: null }, to: owner.user.id, total });
      await giftIn(room, a, owner);
      assert.equal(await score(), 10);
      // A gift the database has and this board wasn't told of: the kept board stays as read.
      await giftIn(room, a, owner);
      assert.equal(await score(), 10);
      // Yesterday's (begun before midnight, told now): not today's, and the board stays.
      tell(since - 1, 500);
      assert.equal(await score(), 10);
      // The day's first and last µs are today's.
      tell(since, 1);
      tell(until - 1, 1);
      assert.equal(await score(), 12);
      // Tomorrow's: this day's board is over, so the next answer is a new read (the database's 20).
      tell(until, 500);
      assert.equal(await score(), 20);
    } finally {
      await db.end();
    }
  });
});
