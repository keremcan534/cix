// Sıralama under load (gifts.mjs topBoard, docs/YUK_TESTI.md): a board is read once and kept RANKINGS_CACHE_MS, so
// hundreds of people opening it at once share one query; after that it shows the gifts sent meanwhile.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

// Sıralama › Oda XP (room-xp.mjs) is kept as long; a room's Katkı board (room-contrib.mjs) as ROOM_CONTRIB_CACHE_MS.
const h = startApi({ RANKINGS_CACHE_MS: '1500', ROOM_CONTRIB_CACHE_MS: '60000' });
const ok = async (p) => {
  const [st, j] = await p;
  assert.equal(st, 200, j.error);
  return j;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

  test('Oda katkı panosu herkese bir kez okunur; odadaki yeni hediye onu hemen yeniler', async () => {
    const a = await h.signUp('Katkıcı');
    const owner = await h.signUp('Katkı Sahibi');
    const viewer = await h.signUp('İzleyen');
    await ok(h.call('POST', '/api/wallet/test-topup', { amount: 10000, ref: rnd(8) }, a.session));
    const room = (await ok(h.call('POST', '/api/rooms', { title: 'Katkı Odası' }, owner.session))).room.id;
    const board = (s) => ok(h.call('GET', `/api/rooms/contrib?room=${room}&side=sent&period=day`, null, s.session));
    const gift = () => ok(h.call('POST', '/api/gifts/send', { to: owner.user.id, giftId: 'g1', count: 1, room, ref: rnd(8) }, a.session));
    await gift();
    const first = await board(viewer);
    assert.deepEqual(first.rows.map((r) => [r.rank, r.user.name, r.score]), [[1, 'Katkıcı', 10]]);
    assert.deepEqual(first.me, { rank: null, score: 0 });
    // Kept: a name changed since is not read again, and my own place comes from the same read.
    await ok(h.call('PATCH', '/api/me', { name: 'Yeni Katkıcı' }, a.session));
    const kept = await board(a);
    assert.deepEqual(kept.rows.map((r) => [r.rank, r.user.name, r.score]), [[1, 'Katkıcı', 10]]);
    assert.deepEqual(kept.me, { rank: 1, score: 10 });
    // A gift in the room drops the kept board: everyone reads it with the gift.
    await gift();
    const after = await board(viewer);
    assert.deepEqual(after.rows.map((r) => [r.rank, r.user.name, r.score]), [[1, 'Yeni Katkıcı', 20]]);
    assert.equal(after.since, first.since);
  });
});
