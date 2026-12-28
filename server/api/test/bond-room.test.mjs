// A bond request sent from a room (bonds.mjs, room-gift.mjs): once accepted its coins count in that room as a gift
// sent there does. Owners, 29 Dec 2026: "mikte değeri geçmedi … oda puanına neden etki etmiyor".
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_ROCKET } from '../room-rocket-rules.mjs';
import { rnd, startApi } from './harness.mjs';

const h = startApi({ PK_PREP_MS: '100', BOND_SWEEP_MS: '300' });
const { call } = h;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** Accounts that may be in a relationship (18+, 3 days old), as in bonds.test.mjs. */
const signUp = async (name) => {
  const u = await h.signUp(name);
  await h.sql.query("UPDATE users SET birth_date = '1995-05-05', created_at = now() - interval '10 days' WHERE id = $1", [u.user.id]);
  return u;
};
const one = async (q, v) => (await h.sql.query(q, v)).rows[0];
const xpOf = async (u) => Number((await one('SELECT room_xp FROM users WHERE id = $1', [u.user.id])).room_xp);

/** A room with a PK running between b and someone else, and a, who has coins. */
async function setUp({ pk = true } = {}) {
  const [owner, a, b, c] = [await signUp('Sahip'), await signUp('Ada'), await signUp('Bora'), await signUp('Cem')];
  const room = (await call('POST', '/api/rooms', { title: 'Bağ Odası' }, owner.session))[1].room.id;
  assert.equal((await call('POST', '/api/wallet/test-topup', { amount: 10000, ref: rnd(6) }, a.session))[0], 200);
  if (pk) {
    const [st, r] = await call('POST', '/api/rooms/pk', { room, mode: 'solo', durationMin: 15, participants: [b.user.id, c.user.id], ref: rnd(6) }, owner.session);
    assert.equal(st, 200, r.error);
    await wait(200);
  }
  return { owner, a, b, room };
}
async function ask(a, b, room, kind = 'cift') {
  const [st, j] = await call('POST', '/api/bonds/request', { to: b.user.id, kind, ref: rnd(6), ...(room && { room }) }, a.session);
  assert.equal(st, 200, j.error);
  return j.bond;
}
const answer = async (b, id, accept) => {
  const [st, j] = await call('POST', '/api/bonds/respond', { id, accept }, b.session);
  assert.equal(st, 200, j.error);
};
const pairs = async (s, room) => (await call('GET', `/api/rooms/pk?room=${room}`, null, s.session))[1].pk.pairs;
const eventOf = (b) => one('SELECT id, room, total::int AS total FROM gift_events WHERE recipient = $1', [b.user.id]);

describe('Odadan gönderilen bağ isteği', () => {
  test('kabul edilince PK’ya, oda puanına, rokete ve Katkı’ya sayılır; istek beklerken sayılmaz', async () => {
    const admin = await signUp('Yönetici');
    await h.sql.query("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
    const [, now] = await call('GET', '/api/admin/rocket', null, admin.session);
    const [rs, rj] = await call('POST', '/api/admin/rocket/config', { config: { ...DEFAULT_ROCKET, enabled: true }, version: now.version }, admin.session);
    assert.equal(rs, 200, rj.error);
    const { owner, a, b, room } = await setUp();
    const katki = async () => (await call('GET', `/api/rooms/contrib?room=${room}&side=received&period=day`, null, b.session))[1].rows;
    const bond = await ask(a, b, room);
    assert.deepEqual(await katki(), [], 'istek beklerken Katkı boş');
    assert.deepEqual(await pairs(b, room), [], 'istek beklerken PK puanı yok');
    assert.equal(await xpOf(owner), 0, 'istek beklerken oda puanı yok');
    await answer(b, bond.id, true);
    const g = await eventOf(b);
    assert.equal(g.room, room, 'hediye kaydında oda var');
    assert.deepEqual(await pairs(b, room), [{ from: a.user.id, to: b.user.id, team: null, points: g.total, gifts: 1 }]);
    assert.equal(await xpOf(owner), g.total, 'oda puanı bir kez');
    assert.equal(Number((await one('SELECT count(*) AS n FROM room_xp_pending', [])).n), 0);
    assert.equal(Number((await one('SELECT coalesce(sum(coins), 0) AS n FROM room_rocket_fuel WHERE room_id = $1', [room])).n), g.total, 'oda roketi');
    assert.deepEqual((await katki()).map((x) => [x.user.id, x.score]), [[b.user.id, g.total]], 'Katkı listesi hemen');
    // The second accept is refused and adds nothing.
    assert.equal((await call('POST', '/api/bonds/respond', { id: bond.id, accept: true }, b.session))[0], 409);
    assert.equal(await xpOf(owner), g.total);
  });

  test('aile ve dost bağı da sayılır', async () => {
    const { owner, a, b, room } = await setUp();
    await answer(b, (await ask(a, b, `oda-${room}`, 'kanka')).id, true);
    const g = await eventOf(b);
    assert.equal((await pairs(b, room))[0].points, g.total);
    assert.equal(await xpOf(owner), g.total);
  });

  test('reddedilen ve profilden gönderilen istek odaya sayılmaz', async () => {
    const { owner, a, b, room } = await setUp();
    await answer(b, (await ask(a, b, room)).id, false);
    assert.equal(await eventOf(b), undefined);
    await answer(b, (await ask(a, b, null, 'kanka')).id, true);
    assert.equal((await eventOf(b)).room, null);
    assert.deepEqual(await pairs(b, room), []);
    assert.equal(await xpOf(owner), 0);
  });

  test('oda kapandıysa ya da gönderen odadan yasaklandıysa bağ kurulur, odaya sayılmaz', async () => {
    const shut = await setUp({ pk: false });
    const first = await ask(shut.a, shut.b, shut.room);
    assert.equal((await call('POST', '/api/rooms/close', { id: shut.room }, shut.owner.session))[0], 200);
    await answer(shut.b, first.id, true);
    assert.equal((await eventOf(shut.b)).room, null);
    assert.equal(await xpOf(shut.owner), 0);

    const ban = await setUp();
    const second = await ask(ban.a, ban.b, ban.room);
    await h.sql.query('INSERT INTO room_bans (room_id, user_id, by_user) VALUES ($1, $2, $3)', [ban.room, ban.a.user.id, ban.owner.user.id]);
    await answer(ban.b, second.id, true);
    assert.equal((await eventOf(ban.b)).room, null);
    assert.deepEqual(await pairs(ban.b, ban.room), []);
    assert.equal(await xpOf(ban.owner), 0);
  });
});
