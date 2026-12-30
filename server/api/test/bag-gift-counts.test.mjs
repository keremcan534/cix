// A gift sent from Çantam counts in its room as one paid with coins does (backpack.mjs, room-gift.mjs). Owners, 30 Dec
// 2026: "kazanılan hediyeler kişilere işlemeli ayrıca pk ve cazibe puanına da yazılmalı. hediye hediyedir".
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { GIFTS } from '../catalog.mjs';
import { DEFAULT_ROCKET } from '../room-rocket-rules.mjs';
import { rnd, startApi } from './harness.mjs';

const h = startApi({ PK_PREP_MS: '100', AGENCY_JOBS: '0' });
const { call } = h;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = async (p, what = '') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const one = async (q, v) => (await h.sql.query(q, v)).rows[0];
const num = async (q, v) => Number((await one(q, v)).n);
const KALP = GIFTS.get('g2');
const signUp = async (name) => {
  const u = await h.signUp(name);
  await h.sql.query("UPDATE users SET birth_date = '1995-05-05', created_at = now() - interval '10 days' WHERE id = $1", [u.user.id]);
  return u;
};
const put = async (who, count, source = 'wind') => {
  await h.sql.query("INSERT INTO backpack_moves (user_id, gift_id, delta, source, ref) VALUES ($1, 'g2', $2, $3, $4)", [who.user.id, count, source, rnd(6)]);
  await h.sql.query("INSERT INTO backpack_items (user_id, gift_id, count) VALUES ($1, 'g2', $2) ON CONFLICT (user_id, gift_id) DO UPDATE SET count = backpack_items.count + $2", [who.user.id, count]);
};
const send = (who, to, room, body = {}) => call('POST', '/api/backpack/send', { to: to.user.id, giftId: 'g2', count: 1, room, ref: rnd(6), ...body }, who.session);
const xpOf = (u) => num('SELECT room_xp AS n FROM users WHERE id = $1', [u.user.id]);
const pairs = async (s, room) => (await ok(call('GET', `/api/rooms/pk?room=${room}`, null, s.session))).pk.pairs;

async function setUp() {
  const [owner, a, b, c] = [await signUp('Sahip'), await signUp('Ada'), await signUp('Bora'), await signUp('Cem')];
  const room = (await ok(call('POST', '/api/rooms', { title: 'Çanta Odası' }, owner.session), 'oda')).room.id;
  await ok(call('POST', '/api/rooms/pk', { room, mode: 'solo', durationMin: 15, participants: [b.user.id, c.user.id], ref: rnd(6) }, owner.session), 'pk');
  await wait(200);
  await put(a, 20);
  return { owner, a, b, room };
}

describe('Çantadan atılan hediye normal hediye gibi sayılır', () => {
  before(async () => {
    const admin = await h.account('Yönetici', 'admin');
    const now = await ok(call('GET', '/api/admin/rocket', null, admin.session));
    await ok(call('POST', '/api/admin/rocket/config', { config: { ...DEFAULT_ROCKET, enabled: true }, version: now.version }, admin.session), 'roket');
  });

  test('PK, oda seviyesi, oda roketi, Katkı ve Yankı; tekrar istek ikinci kez saymaz; jeton ve Cömertlik oynamaz', async () => {
    const { owner, a, b, room } = await setUp();
    const total = KALP.price * 5;
    const ref = rnd(6);
    const both = await Promise.all([1, 2].map(() => send(a, b, room, { count: 5, ref })));
    assert.deepEqual(both.map(([st, j]) => [st, j.replay]).sort(), [[200, false], [200, true]]);
    await ok(send(a, b, room, { count: 5, ref }), 'geç gelen tekrar');
    assert.deepEqual(await pairs(b, room), [{ from: a.user.id, to: b.user.id, team: null, points: total, gifts: 1 }], 'PK puanı');
    assert.equal(await xpOf(owner), total, 'oda puanı');
    assert.equal(await num('SELECT count(*) AS n FROM room_xp_pending', []), 0);
    assert.equal(await num('SELECT coalesce(sum(coins), 0) AS n FROM room_rocket_fuel WHERE room_id = $1', [room]), total, 'oda roketi');
    const katki = (await ok(call('GET', `/api/rooms/contrib?room=${room}&side=received&period=day`, null, b.session))).rows;
    assert.deepEqual(katki.map((x) => [x.user.id, x.score]), [[b.user.id, total]]);
    const [mine, hers] = [(await ok(call('GET', '/api/me', null, a.session))).user, (await ok(call('GET', '/api/me', null, b.session))).user];
    assert.deepEqual([mine.coins, mine.wealthXp], [0, 0]);
    assert.deepEqual([hers.diamonds, hers.charmXp], [total, total], 'elmas ve Yankı');
  });

  test('her kaynaktan gelen (görev, roket, çark) aynı sayılır', async () => {
    const { owner, a, b, room } = await setUp();
    for (const source of ['call_task', 'rocket']) await put(a, 1, source);
    await ok(send(a, b, room, { count: 1 }));
    await ok(send(a, b, room, { count: 10 }));
    assert.equal(await xpOf(owner), KALP.price * 11);
  });

  test('aralarında bağ varsa bağın puanı da artar', async () => {
    const { a, b, room } = await setUp();
    await h.credit(a.user.id, 10_000);
    const { bond } = await ok(call('POST', '/api/bonds/request', { to: b.user.id, kind: 'kanka', ref: rnd(6) }, a.session), 'istek');
    await ok(call('POST', '/api/bonds/respond', { id: bond.id, accept: true }, b.session), 'kabul');
    const coins = () => num('SELECT gift_coins AS n FROM bonds WHERE id = $1', [bond.id]);
    const had = await coins();
    await ok(send(a, b, room));
    assert.equal(await coins(), had + KALP.price);
  });

  test('test hesabının çanta hediyesi gerçek kişinin odasında hiçbir yere sayılmaz', async () => {
    const { owner, a, b, room } = await setUp();
    await h.sql.query("INSERT INTO crew_accounts (user_id, role, note, made_by) VALUES ($1, 'member', 'deneme', $2)", [a.user.id, owner.user.id]);
    await send(a, b, room);
    assert.equal(await xpOf(owner), 0);
    assert.deepEqual(await pairs(b, room), []);
  });
});
