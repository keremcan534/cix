// Dinamik oda sıralaması (room-rank.mjs, room-rank-rules.mjs) against a real Postgres: the six parts and their caps, the
// phones' reports counted only for people in the room, AFK, returning visitors, Canlı ayarlar changing the numbers, pins
// first in the list, and only admins reading the scores or pinning.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { RANK_DEFAULTS, rankOrder, scoreRoom } from '../room-rank-rules.mjs';
import { rnd, startApi } from './harness.mjs';

const h = startApi({}, { moneyCheck: { skip: ['gifts'], why: 'hediye geçmişini sıralama penceresi için doğrudan yazar' } });
const { call, signUp } = h;
const q = (sql, args = []) => h.sql.query(sql, args);
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error ?? ''}`);
  return j;
};
const open = async (owner, title = `Oda ${rnd(3)}`) => (await ok(call('POST', '/api/rooms', { title }, owner.session), 'oda')).room.id;
/** Someone in a room's voice since `minAgo` minutes (as LiveKit's webhook writes room_presence). */
const enter = (room, who, minAgo = 10) => q("INSERT INTO room_presence (room, identity, joined_at) VALUES ($1, $2, now() - make_interval(mins => $3)) ON CONFLICT DO NOTHING", [`oda-${room}`, who.user.id, minAgo]);
const recompute = async (admin) => ok(call('POST', '/api/admin/room-rank/recompute', null, admin.session), 'hesapla');
const roomIn = (view, id) => view.rooms.find((r) => r.id === id);
const settings = async (admin, changes) => {
  const view = await ok(call('GET', '/api/admin/live-settings', null, admin.session), 'ayarlar');
  return ok(call('POST', '/api/admin/live-settings', { changes, reason: 'Sıralama testi', baseV: view.v, confirm: true }, admin.session), 'ayar kaydı');
};

describe('Dinamik oda sıralaması: hesap', () => {
  test('altı kriter, tavanlar ve kapalı kriter', () => {
    const now = Date.now();
    const people = Array.from({ length: 30 }, (_, i) => ({ user: `u${i}`, joinedAt: now - 25 * 60_000, afk: false }));
    const talk = new Map(people.slice(0, 12).map((p) => [p.user, 40]));
    const s = scoreRoom({ people, talk, chatters: new Set(people.slice(0, 15).map((p) => p.user)), giftCoins: 40_000, returners: new Set(people.slice(0, 20).map((p) => p.user)) }, RANK_DEFAULTS, now);
    assert.deepEqual(s.parts, { users: 25, voice: 20, stay: 20, gifts: 15, chat: 10, returning: 10 });
    assert.equal(s.score, 100);
    // Few people, short stays, AFK and talk below the minimum.
    const few = [
      { user: 'a', joinedAt: now - 5 * 60_000, afk: false },
      { user: 'b', joinedAt: now - 3 * 60_000, afk: false },
      { user: 'c', joinedAt: now - 30 * 60_000, afk: true },
      { user: 'd', joinedAt: now - 20_000, afk: false },
    ];
    const t = scoreRoom({ people: few, talk: new Map([['a', 31], ['b', 29], ['c', 300]]), chatters: new Set(['a', 'c', 'zz']), giftCoins: 2_500, returners: new Set(['b']) }, RANK_DEFAULTS, now);
    assert.deepEqual(t.parts, { users: 2, voice: 2, stay: 4, gifts: 2, chat: 1, returning: 1 });
    assert.equal(t.counts.afk, 1);
    assert.deepEqual(scoreRoom({ people: few, talk: new Map(), chatters: new Set(), giftCoins: 0, returners: new Set() }, { ...RANK_DEFAULTS, rankUsersOn: 0 }, now).parts.users, 0, 'kapalı kriter');
  });

  test('sıra: sabitlenenler başta, sonra puan, sonra kişi', () => {
    const rows = [
      { id: 'a', score: 40, listeners: 3, created_at: '2026-11-01' },
      { id: 'b', score: 70, listeners: 1, created_at: '2026-11-01' },
      { id: 'c', score: 10, listeners: 9, created_at: '2026-11-01', pin: { position: 2, createdAt: '2026-11-02' } },
      { id: 'd', score: null, listeners: 0, created_at: '2026-11-01', pin: { position: 1, createdAt: '2026-11-03' } },
      { id: 'e', score: 40, listeners: 5, created_at: '2026-11-01' },
    ];
    assert.deepEqual(rows.sort(rankOrder).map((r) => r.id), ['d', 'c', 'b', 'e', 'a']);
  });
});

describe('Dinamik oda sıralaması: sunucuda', () => {
  // Mikrofonda AFK (owners, 13 Dec 2026): agency owners are never moved; only an active (approved) agency counts.
  test('Mikrofonda AFK: yalnız aktif ajansın sahibi muaf; ajansı kapanınca muafiyet biter', async () => {
    process.env.LIVEKIT_KEYS ??= 'testkey: testsecret';
    const { AGENCY_OWNERS_SQL } = await import('../room-rank.mjs');
    const [boss, plain, pending] = await Promise.all([1, 2, 3].map(() => signUp()));
    const agency = async (who, status) =>
      (await q('INSERT INTO agencies (code, name, level, status, owner_id) VALUES ($1, $2, 1, $3, $4) RETURNING id', [`A${rnd(4).toUpperCase()}`, `Afk ${rnd(4)}`, status, who.user.id])).rows[0].id;
    const ag = await agency(boss, 'approved');
    await agency(pending, 'pending');
    const owners = async () => new Set((await q(AGENCY_OWNERS_SQL, [[boss, plain, pending].map((x) => x.user.id)])).rows.map((x) => x.owner_id));
    assert.deepEqual([...(await owners())], [boss.user.id], 'aktif ajansın sahibi muaf; sıradan kişi ve başvurusu bekleyen değil');
    await q("UPDATE agencies SET status = 'closed', closed_at = now() WHERE id = $1", [ag]);
    assert.equal((await owners()).size, 0, 'ajans kapandı: kural yeniden geçerli');
  });

  test('odadakiler, raporlar, hediye ve ayarlar puana; liste puana göre', async () => {
    const admin = await h.account(`Sıralama Yöneticisi ${rnd(3)}`, 'admin');
    const a = await signUp('Kalabalık Oda');
    const b = await signUp('Hediyeli Oda');
    const people = await Promise.all(['Ada', 'Bora', 'Cem', 'Deniz'].map((n) => signUp(n)));
    const roomA = await open(a, 'Kalabalık');
    const roomB = await open(b, 'Hediyeli');
    for (const p of people.slice(0, 3)) await enter(roomA, p, 12);
    await enter(roomB, people[3], 2);
    // A report counts only for someone in the room: Deniz is in B, not A.
    const report = (who, room, body) => ok(call('POST', '/api/rooms/activity', { room, ...body }, who.session), 'rapor');
    await report(people[0], roomA, { talkSec: 45, chats: 2, idle: false });
    // Bora hasn't touched the screen for 15 minutes: AFK (the panel's 10).
    await report(people[1], roomA, { talkSec: 10, chats: 0, idleSec: 900, background: false });
    await report(people[3], roomA, { talkSec: 60, chats: 5, idle: false });
    // Gifts in B: 3.000 coins in the window, older ones don't count.
    await q("INSERT INTO gift_events (sender, recipient, gift_id, count, unit_price, total, room, ref, created_at) VALUES ($1, $2, 'g1', 1, 3000, 3000, $3, $4, now() - interval '5 minutes'), ($1, $2, 'g1', 1, 9000, 9000, $3, $5, now() - interval '2 hours')", [people[3].user.id, b.user.id, roomB, rnd(6), rnd(6)]);

    const v = await recompute(admin);
    const A = roomIn(v, roomA);
    const B = roomIn(v, roomB);
    // A: Ada and Cem (Bora is AFK) → 2 users; Ada talked 45 s → voice 2; 12 min average → stay 12; Ada wrote → chat 1.
    assert.deepEqual(A.parts, { users: 2, voice: 2, stay: 12, gifts: 0, chat: 1, returning: 0 });
    assert.equal(A.score, 17);
    assert.equal(A.counts.afk, 1);
    // B: Deniz has been there 2 minutes; the gifts give 3 points.
    assert.deepEqual(B.parts, { users: 1, voice: 0, stay: 2, gifts: 3, chat: 0, returning: 0 });

    const order = (await ok(call('GET', '/api/rooms', null, people[0].session), 'liste')).rooms;
    const ia = order.findIndex((r) => r.id === roomA);
    const ib = order.findIndex((r) => r.id === roomB);
    assert.ok(ia >= 0 && ib >= 0 && ia < ib, 'yüksek puanlı oda önde');
    assert.equal(order[ia].rankScore, 17);
    assert.equal(order[ia].pinned, false);
    assert.equal(typeof order[ia].listeners, 'number', 'eski alanlar yerinde');

    // Canlı ayarlar: 5 points a person, gifts off, AFK after 20 minutes (Bora counts again: 3 people).
    await settings(admin, { rank_users_per: 5, rank_gift_on: 0, rank_afk_min: 20 });
    const v2 = await recompute(admin);
    assert.equal(roomIn(v2, roomA).parts.users, 15);
    assert.equal(roomIn(v2, roomB).parts.gifts, 0);
    assert.equal(v2.rules.rankUsersPer, 5);
    // An app in the background is AFK whatever its last touch.
    await report(people[2], roomA, { talkSec: 0, chats: 0, idleSec: 0, background: true });
    assert.equal(roomIn(await recompute(admin), roomA).counts.afk, 1);
    await settings(admin, { rank_users_per: 1, rank_gift_on: 1, rank_afk_min: 10 });

    // Reports: a bad room, and too many in a minute.
    assert.equal((await call('POST', '/api/rooms/activity', { room: 'yok', talkSec: 10 }, people[0].session))[0], 400);
  });

  test('tekrar gelen: ayrı kaldıktan sonra dönen sayılır, hemen dönen sayılmaz', async () => {
    const admin = await h.account(`Sıralama Yöneticisi ${rnd(3)}`, 'admin');
    const owner = await signUp('Sadık Oda');
    const fan = await signUp('Sadık');
    const quick = await signUp('Gir Çık');
    const room = await open(owner);
    const token = (who) => ok(call('GET', `/token?room=oda-${room}`, null, who.session), 'ses');
    await token(fan);
    await token(quick);
    // The fan was last here 2 hours ago; the other one a minute ago.
    await q("UPDATE room_returns SET last_seen = now() - interval '2 hours' WHERE owner = $1 AND user_id = $2", [owner.user.id, fan.user.id]);
    await q("UPDATE room_returns SET last_seen = now() - interval '1 minute' WHERE owner = $1 AND user_id = $2", [owner.user.id, quick.user.id]);
    await token(fan);
    await token(quick);
    const rows = (await q('SELECT user_id, returned_at FROM room_returns WHERE owner = $1', [owner.user.id])).rows;
    assert.ok(rows.find((x) => x.user_id === fan.user.id).returned_at, 'dönen');
    assert.equal(rows.find((x) => x.user_id === quick.user.id).returned_at, null, 'gir-çık sayılmaz');
    await enter(room, fan, 5);
    await enter(room, quick, 5);
    assert.equal(roomIn(await recompute(admin), room).parts.returning, 1);
  });

  test('sabitleme: yalnız yönetici; boş oda da listede başta; süre ve kaldırma; denetim kaydı', async () => {
    const admin = await h.account(`Sıralama Yöneticisi ${rnd(3)}`, 'admin');
    const owner = await signUp('Sabit Oda');
    const viewer = await signUp('Bakan');
    const room = await open(owner, 'Sabit');
    const me = (await ok(call('GET', '/api/me', null, owner.session), 'ben')).user;
    const pin = (body, s = admin.session) => call('POST', '/api/admin/room-rank/pin', body, s);

    assert.equal((await pin({ owner: owner.user.id, position: 1 }, viewer.session))[0], 403);
    assert.equal((await call('GET', '/api/admin/room-rank', null, viewer.session))[0], 403);
    assert.equal((await pin({ owner: owner.user.id, position: 0 }))[0], 400);
    assert.equal((await pin({ owner: owner.user.id, position: 1, until: '2020-01-01T00:00:00Z' }))[0], 400);
    assert.equal((await pin({ owner: '999999999999', position: 1 }))[0], 404);
    // By the owner's 8-digit number, as the panel sends it.
    const p = await ok(pin({ owner: me.publicNo, position: 1, note: 'Kampanya' }), 'sabitle');
    assert.deepEqual([p.pin.owner.id, p.pin.position, p.pin.note], [owner.user.id, 1, 'Kampanya']);

    const list = (await ok(call('GET', '/api/rooms', null, viewer.session), 'liste')).rooms;
    assert.equal(list[0].id, room, 'sabitlenen oda en başta');
    assert.equal(list[0].pinned, true);
    const view = await ok(call('GET', '/api/admin/room-rank', null, admin.session), 'panel');
    assert.equal(view.pins.find((x) => x.owner.id === owner.user.id).room, room);
    assert.equal((await q("SELECT count(*)::int AS n FROM audit_events WHERE action = 'room_rank.pin' AND target = $1", [owner.user.id])).rows[0].n, 1);

    // A pin whose time is up no longer counts.
    await q("UPDATE room_rank_pins SET until = now() - interval '1 minute' WHERE owner = $1", [owner.user.id]);
    assert.equal((await ok(call('GET', '/api/rooms', null, viewer.session), 'liste')).rooms.find((r) => r.id === room)?.pinned ?? false, false);

    await ok(call('POST', '/api/admin/room-rank/unpin', { owner: owner.user.id }, admin.session), 'kaldır');
    assert.equal((await call('POST', '/api/admin/room-rank/unpin', { owner: owner.user.id }, admin.session))[0], 404);
  });
});
