// Değişmez sahip kuralları: rules the owners set for good, kept here in one place so a change to the mic code that
// breaks one of them fails here, whatever it was for. Add a rule here when the owners settle one.
//
// 1. Mikrofonda AFK never takes the room owner, the Patron koltuğu's holder or the owner of an approved agency off a
//    mic (owners, 13 Dec 2026: "Ajans sahipleri mikten düşmesin"), on any mic, the crowned mic 1 (seat 0) included.
// 2. The room owner coming back to the crowned mic 1 moves whoever sits there to a free mic, the Balkon only when no
//    free mic is known; this is not AFK, and it holds for agency owners too (14 Dec 2026). Owners, 15 Dec 2026: agency
//    owners on mic 1 went to the Balkon each time the owner came in, never on mic 2: "bir yeri yaparken niye bu temel
//    kural gözden kaçıyor".
// 3. Nobody stays on a locked mic (14 Dec 2026), agency owners included: a lock is the room staff's decision, not AFK.
//    Except the room owner on their own crowned mic 1: their sitting there lifts its lock (owners, 15 Dec 2026: mic 1
//    could be locked but an older app had no way to unlock it).
//
// Every seat number is tried, 0 first: "1. koltuk" in the app is seat 0 on the server.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { afkExempt, afkSeatAction } from '../afk-seat-rules.mjs';
import { crownBumpSeat, seatClashes } from '../seat-settle-rules.mjs';
import { rnd, startApi } from './harness.mjs';

const SEATS = Array.from({ length: 15 }, (_, i) => i);

describe('Değişmez sahip kuralları: kural (sunucusuz)', () => {
  const now = 1_800_000_000_000;
  const room = { owner: 'sahip', boss: 'patron', agencyOwners: new Set(['ajans']) };
  const asleep = (uid, seat, idleMin = 500) =>
    afkSeatAction({ seat, micOn: false, report: { idleSec: idleMin * 60, at: now, background: true }, exempt: afkExempt(uid, room), minutes: 60, now });

  for (const seat of SEATS)
    test(`AFK: ${seat + 1}. koltukta (sunucuda ${seat}) oda sahibi, Patron ve ajans sahibi inmez, uyarı da almaz; sıradan kişi iner`, () => {
      for (const uid of ['sahip', 'patron', 'ajans']) {
        assert.equal(asleep(uid, seat), 'none', `${uid} ${seat}`);
        assert.equal(asleep(uid, seat, 56), 'none', `${uid} ${seat} uyarı`);
      }
      assert.equal(asleep('kisi', seat), 'remove');
      assert.equal(asleep('kisi', seat, 56), 'warn');
    });

  test('sahip 1. koltuğu geri alınca oradaki kişi bir mikrofona: bildiği boş mikrofon, yoksa Balkon', () => {
    const p = (identity, seat) => ({ identity, seat, joinedAt: 1, micOn: false });
    // The owner (their phone wrote seat 0 itself) wins mic 0, wherever the agency owner sat first.
    assert.deepEqual(seatClashes([p('ajans', 0), p('sahip', 0)], new Map([[0, 'ajans']]), 'sahip').get(0), ['sahip', 'ajans']);
    // The mic the owner left.
    assert.equal(crownBumpSeat([p('ajans', 0), p('sahip', 0), p('x', 1)], new Set(), 4), 4);
    // Else the lowest free one below the highest mic in use (it exists), never a locked one.
    assert.equal(crownBumpSeat([p('ajans', 0), p('sahip', 0), p('x', 1), p('y', 5)], new Set([2])), 3);
    assert.equal(crownBumpSeat([p('ajans', 0), p('sahip', 0), p('y', 5)], new Set(), null, new Set([1])), 2);
    // No mic known to be free: the Balkon.
    assert.equal(crownBumpSeat([p('ajans', 0), p('sahip', 0)]), null);
    assert.equal(crownBumpSeat([p('ajans', 0), p('sahip', 0), p('x', 1), p('y', 2)], new Set(), 2), null);
  });
});

// A fake LiveKit that keeps its rooms and people (as test/seat-settle.test.mjs).
const voice = new Map();
const lk = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    const method = req.url.split('/').pop();
    const b = JSON.parse(body || '{}');
    const send = (status, j) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(j));
    const people = voice.get(b.room);
    const p = people?.get(b.identity);
    switch (method) {
      case 'ListRooms':
        return send(200, { rooms: [...voice].map(([name, x]) => ({ name, num_participants: x.size })) });
      case 'ListParticipants':
        return send(200, { participants: [...(people?.values() ?? [])] });
      case 'GetParticipant':
        return p ? send(200, p) : send(404, { code: 'not_found' });
      case 'UpdateParticipant':
        if (!p) return send(404, { code: 'not_found' });
        for (const [k, v] of Object.entries(b.attributes ?? {})) if (v === '') delete p.attributes[k];
        else p.attributes[k] = v;
        if (b.permission) p.permission = b.permission;
        return send(200, p);
      default:
        return send(200, {});
    }
  });
});
await new Promise((r) => lk.listen(0, '127.0.0.1', r));
after(() => new Promise((r) => (lk.closeAllConnections?.(), lk.close(r))));

const h = startApi({ LIVEKIT_API_URL: `http://127.0.0.1:${lk.address().port}`, SEAT_SETTLE_MS: '100' });
const { call, signUp } = h;
const ok = async (p, what = 'istek') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const until = async (fn, ms = 5000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, 25));
  }
  return false;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const openRoom = async (owner) => (await ok(call('POST', '/api/rooms', { title: `Oda ${rnd(2)}` }, owner.session), 'oda')).room.id;
let clock = 2_000_000;
/** In the room's voice with an older app's token (writes its own `seat`), microphone off. */
const enter = (room, who, seat = null) => {
  if (!voice.has(room)) voice.set(room, new Map());
  voice.get(room).set(who.user.id, {
    identity: who.user.id,
    name: who.user.name,
    joinedAt: String(clock++),
    attributes: seat === null ? {} : { seat: String(seat) },
    permission: { canSubscribe: true, canPublish: true, canPublishData: true, canUpdateMetadata: true },
    tracks: [],
  });
};
const sitOwn = (room, who, seat) => (voice.get(room).get(who.user.id).attributes.seat = String(seat));
const seatOf = (room, who) => voice.get(room)?.get(who.user.id)?.attributes.seat ?? null;
const agencyOwner = async (name) => {
  const who = await signUp(name);
  await h.sql.query("INSERT INTO agencies (code, name, level, status, owner_id) VALUES ($1, $2, 1, 'approved', $3)", [`S${rnd(4).toUpperCase()}`, `Sahip Kuralı ${rnd(4)}`, who.user.id]);
  return who;
};
/** Their phone says: in the background, no touch for 500 minutes. */
const idle = (who, roomId) => ok(call('POST', '/api/rooms/activity', { room: roomId, idleSec: 500 * 60, background: true }, who.session), 'rapor');

describe('Değişmez sahip kuralları: sunucuda', () => {
  test('AFK: ajans sahibi 1. koltukta da 2. koltukta da kalır; sıradan kişi ikisinde de iner', async () => {
    const admin = await h.account(`Sahip Kuralı Yöneticisi ${rnd(3)}`, 'admin');
    const owner = await signUp('Oda Sahibi');
    const a = await agencyOwner('Ajans Sahibi A');
    const b = await signUp('Sıradan B');
    const c = await signUp('Sıradan C');
    const roomId = await openRoom(owner);
    const room = `oda-${roomId}`;
    // The owner isn't in the room: mic 1 is anyone's.
    enter(room, a, 0);
    enter(room, b, 1);
    const otherId = await openRoom(await signUp('Öbür Oda Sahibi'));
    const other = `oda-${otherId}`;
    enter(other, c, 0);
    enter(other, a, 1);
    await wait(300);
    for (const [who, id] of [[a, roomId], [b, roomId], [c, otherId], [a, otherId]]) await idle(who, id);
    await ok(call('POST', '/api/admin/room-rank/recompute', null, admin.session), 'hesapla');
    assert.ok(await until(() => seatOf(room, b) === null && seatOf(other, c) === null), 'sıradan kişiler inmedi');
    await wait(300);
    assert.equal(seatOf(room, a), '0', 'ajans sahibi 1. koltuktan indi');
    assert.equal(seatOf(other, a), '1', 'ajans sahibi 2. koltuktan indi');
  });

  test('AFK: Patron koltuğu sahibi 1. koltukta kalır; 1. koltukta tek oturan sıradan kişiye koltuk düzeltmesi dokunmaz', async () => {
    const admin = await h.account(`Sahip Kuralı Yöneticisi ${rnd(3)}`, 'admin');
    const owner = await signUp('Oda Sahibi');
    const boss = await signUp('Patron');
    const plain = await signUp('Sıradan');
    const roomId = await openRoom(owner);
    const room = `oda-${roomId}`;
    await h.sql.query('UPDATE rooms SET boss_id = $2, boss_until = NULL WHERE id = $1', [roomId, boss.user.id]);
    enter(room, boss, 0);
    const otherId = await openRoom(await signUp('Öbür Oda Sahibi'));
    const other = `oda-${otherId}`;
    enter(other, plain, 0);
    enter(other, await signUp('Dinleyici'));
    // Several seat-settle rounds: someone not the owner alone on mic 1 is nobody's clash.
    await wait(500);
    assert.equal(seatOf(other, plain), '0', 'tek oturan 1. koltuktan indirildi');
    await idle(boss, roomId);
    await ok(call('POST', '/api/admin/room-rank/recompute', null, admin.session), 'hesapla');
    await wait(300);
    assert.equal(seatOf(room, boss), '0', 'Patron 1. koltuktan indi');
  });

  test('sahip kendi telefonundan 1. koltuğa yazdı (odaya girdi): ajans sahibi Balkon’a değil boş mikrofona', async () => {
    const owner = await signUp('Oda Sahibi');
    const a = await agencyOwner('Ajans Sahibi A');
    const x = await signUp('X');
    const room = `oda-${await openRoom(owner)}`;
    enter(room, a, 0);
    enter(room, x, 3);
    enter(room, owner);
    await wait(300);
    sitOwn(room, owner, 0);
    assert.ok(await until(() => seatOf(room, a) !== '0'), 'ajans sahibi 0’dan kalkmadı');
    assert.equal(seatOf(room, owner), '0');
    assert.equal(seatOf(room, a), '1', 'boş mikrofona geçmeliydi');
    await wait(300);
    assert.deepEqual([seatOf(room, owner), seatOf(room, a), seatOf(room, x)], ['0', '1', '3'], 'yerleşti');
  });

  test('sahip 2. mikrofondan 1. koltuğa kendi geçti: oradaki sahibin bıraktığı mikrofona', async () => {
    const owner = await signUp('Oda Sahibi');
    const a = await agencyOwner('Ajans Sahibi A');
    const room = `oda-${await openRoom(owner)}`;
    enter(room, a, 0);
    enter(room, owner, 5);
    await wait(300);
    sitOwn(room, owner, 0);
    assert.ok(await until(() => seatOf(room, a) === '5'), `sahibin bıraktığı 5’e geçmeliydi, ${seatOf(room, a)}`);
    assert.equal(seatOf(room, owner), '0');
  });

  test('sahip sunucudan 1. koltuğu aldı (Koltuğuma geç): ajans sahibi telefonun seçtiği boş mikrofona', async () => {
    const owner = await signUp('Oda Sahibi');
    const a = await agencyOwner('Ajans Sahibi A');
    const roomId = await openRoom(owner);
    const room = `oda-${roomId}`;
    enter(room, a, 0);
    enter(room, owner);
    await wait(200);
    assert.equal((await ok(call('POST', '/api/rooms/seat', { room: roomId, action: 'take', seat: 0, bump: 2 }, owner.session), 'take')).seat, 0);
    assert.deepEqual([seatOf(room, owner), seatOf(room, a)], ['0', '2']);
  });

  test('kilitli mikrofonda kimse kalmaz, ajans sahibi de (AFK değil, yetkilinin kilidi)', async () => {
    const owner = await signUp('Oda Sahibi');
    const a = await agencyOwner('Ajans Sahibi A');
    const roomId = await openRoom(owner);
    const room = `oda-${roomId}`;
    enter(room, owner);
    enter(room, a, 0);
    await wait(200);
    await ok(call('POST', '/api/rooms/seat', { room: roomId, action: 'lock', seat: 0 }, owner.session), 'kilit');
    assert.ok(await until(() => seatOf(room, a) === null), 'kilitli 0’dan inmedi');
  });

  test('kilitli 1. koltuk: sahip oturunca (dokunarak ya da odaya girince) kilit kalkar; başkası için kilit sürer', async () => {
    const owner = await signUp('Oda Sahibi');
    const a = await agencyOwner('Ajans Sahibi A');
    const roomId = await openRoom(owner);
    const room = `oda-${roomId}`;
    const locks = async () => (await h.sql.query('SELECT locked_seats FROM rooms WHERE id = $1', [roomId])).rows[0].locked_seats.map(Number);
    enter(room, owner);
    enter(room, a);
    await wait(200);
    await ok(call('POST', '/api/rooms/seat', { room: roomId, action: 'lock', seat: 0 }, owner.session), 'kilit');
    // Anyone else: refused.
    assert.equal((await call('POST', '/api/rooms/seat', { room: roomId, action: 'take', seat: 0 }, a.session))[0], 409);
    // The owner's tap: seated, the lock gone, written in the Moderasyon geçmişi.
    assert.equal((await ok(call('POST', '/api/rooms/seat', { room: roomId, action: 'take', seat: 0 }, owner.session), 'sahip')).seat, 0);
    assert.deepEqual(await locks(), []);
    const log = await h.sql.query("SELECT detail FROM sanction_audit_logs WHERE action = 'room_seat_unlock' AND actor_role = 'room_owner' AND detail->>'room' = $1", [roomId]);
    assert.equal(log.rows.length, 1);

    // Locked again with the owner off it; their phone (an older app, on entering the room) writes mic 1 itself.
    await ok(call('POST', '/api/rooms/seat', { room: roomId, action: 'leave' }, owner.session), 'in');
    await ok(call('POST', '/api/rooms/seat', { room: roomId, action: 'lock', seat: 0 }, owner.session), 'kilit 2');
    sitOwn(room, owner, 0);
    assert.ok(await until(async () => (await locks()).length === 0), 'sahip oturunca kilit kalkmadı');
    await wait(300);
    assert.equal(seatOf(room, owner), '0', 'sahip kendi 1. koltuğundan indirildi');
  });
});
