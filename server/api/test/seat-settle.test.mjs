// Bir mikrofonda tek kişi (seat-settle.mjs), against a fake LiveKit that keeps its rooms and people: an older app
// writes its own `seat` attribute, so two can claim one mic; the server keeps one and writes the others off it.
// 13 Dec 2026: B sat on mic 2 where everyone else saw A; B's phone showed only B.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { rnd, startApi } from './harness.mjs';
import { seatClashes } from '../seat-settle-rules.mjs';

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
  test('0 numara oda sahibinin', () => {
    assert.deepEqual(seatClashes([p('misafir', 0, 1000, true), p('sahip', 0, 9000)], new Map([[0, 'misafir']]), 'sahip').get(0), ['sahip', 'misafir']);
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

  test('oda sahibi 0 numarada: başka biri oraya kendi oturursa iner', async () => {
    const owner = await signUp('Sahip');
    const x = await signUp('Misafir');
    const room = `oda-${await openRoom(owner)}`;
    enter(room, x, { seat: 0, micOn: true });
    enter(room, owner, { seat: 0 });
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
