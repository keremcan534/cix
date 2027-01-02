// Bir mikrofonda tek kişi (seat-settle.mjs), against a fake LiveKit that keeps its rooms and people: an older app
// writes its own `seat` attribute, so two can claim one mic; the server keeps one and writes the others off it.
// 13 Dec 2026: B sat on mic 2 where everyone else saw A; B's phone showed only B.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import http from 'node:http';

import { rnd, startApi } from './harness.mjs';
import { CLASSIC_MICS, freeMic, seatClashes } from '../seat-settle-rules.mjs';

const lkCalls = [];
// LiveKit's rooms: name → Map(identity → participant as LiveKit's JSON has it).
const voice = new Map();
const lk = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    const method = req.url.split('/').pop();
    const b = JSON.parse(body || '{}');
    lkCalls.push({ method, body: b });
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
let clock = 1_000_000;
/** Someone connected with an older app's token (writes their own attributes); `micOn`: an unmuted microphone track. */
const enter = (room, who, { seat = null, micOn = false } = {}) => {
  if (!voice.has(room)) voice.set(room, new Map());
  voice.get(room).set(who.user.id, {
    identity: who.user.id,
    name: who.user.name,
    joinedAt: String(clock++),
    attributes: seat === null ? {} : { seat: String(seat) },
    permission: { canSubscribe: true, canPublish: true, canPublishData: true, canUpdateMetadata: true },
    tracks: micOn ? [{ type: 'AUDIO', source: 'MICROPHONE', muted: false }] : [],
  });
};
/** Their phone writes its own `seat` (an older app sitting from its own screen, or after a reconnect). */
const sitOwn = (room, who, seat) => (voice.get(room).get(who.user.id).attributes.seat = String(seat));
const seatOf = (room, who) => voice.get(room)?.get(who.user.id)?.attributes.seat ?? null;

describe('seatClashes: kim kalır', () => {
  const p = (identity, seat, joinedAt, micOn = false) => ({ identity, seat, joinedAt, micOn });
  test('sunucunun bildiği (önce oturan) kalır, sonradan üstüne oturan iner; mikrofonu açık olsa da', () => {
    const out = seatClashes([p('a', 2, 1000), p('b', 2, 5000, true), p('c', 3, 2000)], new Map([[2, 'a']]));
    assert.deepEqual([...out], [[2, ['a', 'b']]]);
  });
  test('bilinen yoksa her telefonun çizdiği: mikrofonu açık, sonra önce giren, sonra küçük kimlik', () => {
    assert.deepEqual(seatClashes([p('b', 4, 2000), p('a', 4, 1000, true)]).get(4), ['a', 'b']);
    assert.deepEqual(seatClashes([p('b', 4, 2000), p('a', 4, 3000)]).get(4), ['b', 'a']);
    assert.deepEqual(seatClashes([p('z', 4, 2000), p('y', 4, 2000), p('x', 4, 2000)]).get(4), ['x', 'y', 'z']);
  });
  test('aramadan dönen (back), mikrofonu açık ve önce girmiş olsa da oturana yer verir; 0 numara yine sahibinin', () => {
    const [back, sat] = [{ identity: 'a', seat: 4, joinedAt: 1, micOn: true }, { identity: 'b', seat: 4, joinedAt: 2, micOn: false }];
    assert.deepEqual([...seatClashes([back, sat], new Map(), new Set(['a']))], [[4, ['b', 'a']]]);
    const zero = [back, sat].map((p) => ({ ...p, seat: 0 }));
    assert.deepEqual([...seatClashes(zero, new Map(), new Set(['a']))], [[0, ['b', 'a']]]);
  });
  test('freeMic: en küçük boş mikrofon, 1. koltuk en son; düzenin dışına, kilitliye ve bu turda verilene konmaz', () => {
    const at = (...seats) => seats.map((seat, i) => ({ identity: `k${i}`, seat }));
    assert.equal(freeMic(at(4, 4, 1), 'k0', { mics: 6 }), 2);
    assert.equal(freeMic(at(4, 4, 1), 'k0', { mics: 6, locked: new Set([2]), taken: new Set([3]) }), 5);
    assert.equal(freeMic(at(1, 1), 'k0', { mics: 2 }), 0);
    assert.equal(freeMic(at(1, 1), 'k0', { mics: 2, kept: true }), null);
    // The classic grid: its own count, never past what every phone has, unless someone else sits further.
    const full = at(0, 1, 2, 3, 4, 4);
    assert.equal(freeMic(full, 'k5', { classic: 5 }), null);
    assert.equal(freeMic(full, 'k5', {}), 5);
    assert.equal(freeMic(at(0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 9), 'k10', { classic: 15 }), null);
    assert.equal(CLASSIC_MICS, Number(/STANDARD_MICS = (\d+)/.exec(readFileSync(new URL('../../../app/src/data/catalog.ts', import.meta.url), 'utf8'))[1]));
  });
  test('0 numarada da önce oturan kalır, sonradan gelen oda sahibi olsa da (1 Oca 2027)', () => {
    assert.deepEqual(seatClashes([p('misafir', 0, 1000, true), p('sahip', 0, 9000)], new Map([[0, 'misafir']])).get(0), ['misafir', 'sahip']);
  });
  test('tek kişinin oturduğu ya da kimsenin olmadığı mikrofon dokunulmaz', () => {
    assert.equal(seatClashes([p('a', 1, 1), p('b', 2, 1), p('c', null, 1)]).size, 0);
  });
});

describe('Bir mikrofonda tek kişi (canlı)', () => {
  test('13 Ara: eski uygulama dolu 2 numaraya kendi oturdu; sunucu onu indiriyor, A kalıyor', async () => {
    const owner = await signUp('Sahip');
    const a_ = await signUp('A');
    const b_ = await signUp('B');
    const room = `oda-${await openRoom(owner)}`;
    enter(room, owner, { seat: 0 });
    enter(room, a_, { seat: 2 });
    enter(room, b_);
    // The server sees A alone on mic 2 for a while.
    await wait(400);
    const from = lkCalls.length;
    sitOwn(room, b_, 2);
    voice.get(room).get(b_.user.id).tracks = [{ type: 'AUDIO', source: 'MICROPHONE', muted: false }];
    assert.ok(await until(() => seatOf(room, b_) === null), 'B 2 numaradan indirilmedi');
    assert.equal(seatOf(room, a_), '2');
    assert.equal(seatOf(room, owner), '0');
    const writes = lkCalls.slice(from).filter((c) => c.method === 'UpdateParticipant');
    assert.deepEqual(writes.map((c) => [c.body.identity, c.body.attributes]), [[b_.user.id, { seat: '' }]]);
    // Settled: nothing more is written while one sits there.
    await wait(400);
    assert.equal(lkCalls.slice(from).filter((c) => c.method === 'UpdateParticipant').length, 1);
    // Now she sits on a free one: she stays.
    sitOwn(room, b_, 5);
    await wait(400);
    assert.deepEqual([seatOf(room, a_), seatOf(room, b_)], ['2', '5']);
  });

  test('yarış: sunucunun verdiği mikrofona eski bir telefon kendi oturdu (boş sandı); sunucunun verdiği kalır', async () => {
    const owner = await signUp('Sahip');
    const given = await signUp('Davetli');
    const own = await signUp('Eski Uygulama');
    const roomId = await openRoom(owner);
    const room = `oda-${roomId}`;
    enter(room, owner, { seat: 0 });
    // The older phone joined first and talks: on the phones' own rule it would be the one drawn.
    enter(room, own, { micOn: true });
    enter(room, given);
    assert.equal((await ok(call('POST', '/api/rooms/seat', { room: roomId, action: 'take', seat: 6 }, given.session), 'take')).seat, 6);
    // Its screen still showed 6 free: it sits there itself, within the same moment.
    sitOwn(room, own, 6);
    assert.ok(await until(() => seatOf(room, own) === null), 'eski telefon inmedi');
    assert.equal(seatOf(room, given), '6');
  });

  test('eski telefon önce oturduysa sunucu o mikrofonu vermez (409)', async () => {
    const owner = await signUp('Sahip');
    const given = await signUp('Davetli');
    const own = await signUp('Eski Uygulama');
    const roomId = await openRoom(owner);
    const room = `oda-${roomId}`;
    enter(room, own, { seat: 7 });
    enter(room, given);
    const [st, j] = await call('POST', '/api/rooms/seat', { room: roomId, action: 'take', seat: 7 }, given.session);
    assert.equal(st, 409, JSON.stringify(j));
    await wait(300);
    assert.deepEqual([seatOf(room, own), seatOf(room, given)], ['7', null]);
  });

  test('ikisi de kendi oturdu (sunucu kimseyi bilmiyor): her telefonun çizdiği kalır', async () => {
    const owner = await signUp('Sahip');
    const a = await signUp('Önce Gelen');
    const b = await signUp('Sonra Gelen');
    const room = `oda-${await openRoom(owner)}`;
    enter(room, a, { seat: 3 });
    enter(room, b, { seat: 3 });
    assert.ok(await until(() => seatOf(room, b) === null), 'sonra gelen inmedi');
    assert.equal(seatOf(room, a), '3');
  });

  test('oda sahibi 0 numarada oturuyor: başka biri oraya kendi oturursa iner', async () => {
    const owner = await signUp('Sahip');
    const x = await signUp('Misafir');
    const room = `oda-${await openRoom(owner)}`;
    enter(room, owner, { seat: 0 });
    enter(room, x);
    await wait(300);
    enter(room, x, { seat: 0, micOn: true });
    assert.ok(await until(() => seatOf(room, x) === null), 'misafir 0 numaradan inmedi');
    assert.equal(seatOf(room, owner), '0');
  });

  test('14 Ara: kilitli mikrofonda oturan (kendi yazdı ya da altında kilitlendi) iner; öteki telefonlar onu Balkon’da, kendisi koltukta görüyordu', async () => {
    const owner = await signUp('Sahip');
    const a = await signUp('Kilitte Oturan');
    const b = await signUp('Serbestte Oturan');
    const roomId = await openRoom(owner);
    const room = `oda-${roomId}`;
    enter(room, owner, { seat: 0 });
    enter(room, a);
    enter(room, b, { seat: 4 });
    await ok(call('POST', '/api/rooms/seat', { room: roomId, action: 'lock', seat: 5 }, owner.session), 'kilit');
    await wait(300);
    // An older app writes the locked mic itself; the server's own take refuses it.
    sitOwn(room, a, 5);
    assert.ok(await until(() => seatOf(room, a) === null), 'kilitli 5 numaradan inmedi');
    assert.deepEqual([seatOf(room, owner), seatOf(room, b)], ['0', '4'], 'kilitsiz mikrofonlardakiler yerinde');

    // Locked under someone: they come off it too.
    await ok(call('POST', '/api/rooms/seat', { room: roomId, action: 'lock', seat: 4 }, owner.session), 'kilit 2');
    assert.ok(await until(() => seatOf(room, b) === null), 'altında kilitlenen 4 numaradan inmedi');
    // Unlocked: sitting there again stays.
    await ok(call('POST', '/api/rooms/seat', { room: roomId, action: 'unlock', seat: 4 }, owner.session), 'kilit aç');
    sitOwn(room, b, 4);
    await wait(400);
    assert.equal(seatOf(room, b), '4');
  });
});

describe('Düzen küçülünce kimse dışarıda kalmaz (22 Ara)', () => {
  const update = (room, who, body) => call('POST', '/api/rooms/update', { id: room.slice(4), ...body }, who.session);
  const metaOf = () => JSON.parse(lkCalls.filter((c) => c.method === 'UpdateRoomMetadata').at(-1).body.metadata);
  const people = async (n) => {
    const owner = await signUp('Sahip');
    const admin = await signUp('Yönetici');
    const rest = [];
    for (let i = 0; i < n; i++) rest.push(await signUp(`Kişi ${i}`));
    const room = `oda-${await openRoom(owner)}`;
    // Every layout open: the server holds each to its room level.
    await h.sql.query('UPDATE users SET room_xp = 1000000000 WHERE id = $1', [owner.user.id]);
    await ok(call('POST', '/api/rooms/admin', { room: room.slice(4), user: admin.user.id }, owner.session));
    return { owner, admin, rest, room };
  };

  test('12 mikrofon, sahip 7. koltukta; yönetici 6 yapar: sahip boş 6’ya, 1. koltuktaki yerinde, sığmayan Balkon’a', async () => {
    const { owner, admin, rest, room } = await people(7);
    await ok(update(room, owner, { micCount: 12 }));
    enter(room, owner, { seat: 6 });
    // 1, 2, 3, 4 and 5 taken inside; 8 and 9 beyond; mic 6 is the only free one.
    for (const [i, seat] of [0, 1, 2, 3, 4, 7, 8].entries()) enter(room, rest[i], { seat });
    enter(room, admin);
    const from = lkCalls.length;
    await ok(update(room, admin, { micCount: 6 }));
    assert.equal(seatOf(room, owner), '5');
    assert.deepEqual(rest.map((p) => seatOf(room, p)), ['0', '1', '2', '3', '4', null, null]);
    assert.equal(voice.get(room).size, 9, 'kimse odadan çıkmaz');
    assert.equal(metaOf().micCount, 6);
    // Everyone is on their new mic before the stage shrinks.
    const order = lkCalls.slice(from).filter((c) => ['UpdateParticipant', 'UpdateRoomMetadata'].includes(c.method));
    assert.deepEqual(order.slice(0, 1).map((c) => c.body.identity), [owner.user.id]);
    assert.equal(order.findIndex((c) => c.method === 'UpdateRoomMetadata'), 3);
    await wait(400);
    assert.equal(seatOf(room, owner), '5', 'koltuk düzelticisi bozmaz');
  });

  test('Sahne Düzeni: Sinema 4 seçilince 6 ve 7. koltuktakiler taşınır; içeride oturan oynamaz', async () => {
    const { owner, rest, room } = await people(3);
    enter(room, owner, { seat: 0 });
    enter(room, rest[0], { seat: 2 });
    enter(room, rest[1], { seat: 5 });
    enter(room, rest[2], { seat: 6 });
    await ok(update(room, owner, { layoutId: 'cinema-4' }));
    assert.equal(metaOf().layoutId, 'cinema-4');
    assert.deepEqual([owner, ...rest].map((p) => seatOf(room, p)), ['0', '2', '1', '3']);
  });

  test('klasik düzene dönüş: sayıyı uygulama söyler; kilitli 1. koltuk sahibe açılır; üye değiştiremez', async () => {
    const { owner, rest, room } = await people(1);
    await ok(update(room, owner, { layoutId: 'audio-20' }));
    await ok(call('POST', '/api/rooms/seat', { room: room.slice(4), action: 'lock', seat: 0 }, owner.session));
    enter(room, owner, { seat: 15 });
    enter(room, rest[0], { seat: 12 });
    assert.equal((await update(room, rest[0], { layoutId: null, mics: 1 }))[0], 403);
    assert.equal(seatOf(room, owner), '15');
    await ok(update(room, owner, { layoutId: null, mics: 10 }));
    assert.deepEqual([seatOf(room, owner), seatOf(room, rest[0])], ['0', '1']);
    assert.deepEqual(metaOf().lockedSeats, []);
  });

  test('sesi olmayan ya da boş oda: düzen yine değişir', async () => {
    const { owner, room } = await people(0);
    await ok(update(room, owner, { layoutId: 'audio-2' }));
    await ok(update(room, owner, { layoutId: 'audio-6' }));
    assert.equal(metaOf().layoutId, 'audio-6');
  });
});
