// Dış aramadaki kişi odadan ve mikrofondan düşmez (call-hold.mjs), against a real Postgres and a fake LiveKit that keeps
// its rooms and people. Owners, 27 Dec 2026: "biz odadan ve uygulamadan kimseyi düşürmeyelim arama esnasında."
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { rnd, startApi } from './harness.mjs';
import { HOLD_MS, callersOf, dropCall, noteCall, onCall } from '../call-hold.mjs';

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
        return send(200, p);
      default:
        return send(200, {});
    }
  });
});
await new Promise((r) => lk.listen(0, '127.0.0.1', r));
after(() => new Promise((r) => (lk.closeAllConnections?.(), lk.close(r))));

const h = startApi({ LIVEKIT_API_URL: `http://127.0.0.1:${lk.address().port}`, SEAT_SETTLE_MS: '100', ROOM_STAFF_SWEEP_MS: '150', ROOM_CLOSE_NOTICE_MS: '30' });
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
/** Several whole looks of both timers (the seats' 100 ms, the staff's 150 ms). */
const looks = () => wait(600);
const openRoom = async (owner) => (await ok(call('POST', '/api/rooms', { title: `Oda ${rnd(2)}` }, owner.session), 'oda')).room.id;
let clock = 1_000_000;
const enter = (id, who, { seat = null, micOn = false } = {}) => {
  const room = `oda-${id}`;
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
const gone = (id, who) => voice.get(`oda-${id}`).delete(who.user.id);
const seatOf = (id, who) => voice.get(`oda-${id}`)?.get(who.user.id)?.attributes.seat ?? null;
const report = (id, who, b) => ok(call('POST', '/api/rooms/activity', { room: id, talkSec: 0, chats: 0, idleSec: 0, background: true, ...b }, who.session), 'rapor');
const take = (id, who, seat) => call('POST', '/api/rooms/seat', { room: id, action: 'take', seat }, who.session);
const rowOf = async (id) => (await h.sql.query('SELECT no_staff_since, empty_since, paused_at FROM rooms WHERE id = $1', [id])).rows[0];
let admin;
const asAdmin = async () => (admin ??= await h.account('Yönetici', 'admin'));
async function setLive(changes) {
  await asAdmin();
  const [, view] = await call('GET', '/api/admin/live-settings', null, admin.session);
  await ok(call('POST', '/api/admin/live-settings', { changes, reason: 'Dış arama testi', baseV: view.v, confirm: true }, admin.session), 'ayar');
}
const count = async () => ok(call('POST', '/api/admin/room-rank/recompute', {}, (await asAdmin()).session), 'sayım');

describe('kural (call-hold.mjs)', () => {
  test('aramada olan bilinir, bitince ya da son sözünden bir saat sonra unutulur', () => {
    noteCall('oda', 'a', true, 1000);
    noteCall('oda', 'b', true, 1000);
    noteCall('oda', 'b', false, 2000);
    assert.equal(onCall('oda', 'a', 2000), true);
    assert.equal(onCall('oda', 'b', 2000), false);
    assert.equal(onCall('baska', 'a', 2000), false);
    assert.deepEqual(callersOf('oda', 2000), ['a']);
    assert.equal(onCall('oda', 'a', 1000 + HOLD_MS - 1), true);
    assert.equal(onCall('oda', 'a', 1000 + HOLD_MS + 1), false);
    assert.deepEqual(callersOf('oda', 1000 + HOLD_MS + 1), []);
    noteCall('oda', 'a', true, 1000);
    dropCall('oda', 'a');
    assert.equal(onCall('oda', 'a', 1000), false);
  });
});

describe('dış aramadaki kişi', () => {
  test('uzun aramada mikrofondan Balkona alınmaz; aynı sürede dokunmayan ama aramada olmayan alınır', async () => {
    const owner = await signUp('Sahip');
    const caller = await signUp('Arayan');
    const idle = await signUp('Dalgın');
    const room = await openRoom(owner);
    enter(room, owner, { seat: 0 });
    enter(room, caller, { seat: 2 });
    enter(room, idle, { seat: 3 });
    await report(room, caller, { idleSec: 200 * 60, onCall: true });
    await report(room, idle, { idleSec: 200 * 60 });
    await count();
    assert.equal(seatOf(room, idle), null, 'kural duruyor');
    assert.equal(seatOf(room, caller), '2', 'aramadaki mikrofonda kaldı');
    // The call is over: counted as anyone else from then on (their phone counts the end as a touch).
    await report(room, caller, { idleSec: 200 * 60, onCall: false });
    await count();
    assert.equal(seatOf(room, caller), null);
  });

  test('bağlantısı aramada koparsa mikrofonu tutulur: üye oturamaz, dönünce yerine geçer', async () => {
    const owner = await signUp('Sahip');
    const caller = await signUp('Arayan');
    const guest = await signUp('Misafir');
    const room = await openRoom(owner);
    enter(room, owner, { seat: 0 });
    enter(room, caller, { seat: 4 });
    enter(room, guest);
    await looks();
    await report(room, caller, { onCall: true });
    gone(room, caller);
    await looks();
    const [st, j] = await take(room, guest, 4);
    assert.equal(st, 409, 'aramadakinin mikrofonu verildi');
    assert.match(j.error, /telefon görüşmesinde/);
    // An older app sits there from its own screen: whoever is on the call has it back on their return.
    enter(room, guest, { seat: 4 });
    await looks();
    enter(room, caller, { seat: 4 });
    assert.ok(await until(() => seatOf(room, guest) === null), 'dönen, mikrofonunu geri almadı');
    assert.equal(seatOf(room, caller), '4');
    // The call over, a mic they leave is anyone's.
    await report(room, caller, { onCall: false });
    gone(room, caller);
    await looks();
    assert.equal((await take(room, guest, 4))[0], 200);
  });

  test('yetkili, aramadakinin boş duran mikrofonuna oturabilir; odadan çıkarılanın yeri tutulmaz', async () => {
    const owner = await signUp('Sahip');
    const caller = await signUp('Arayan');
    const guest = await signUp('Misafir');
    const room = await openRoom(owner);
    enter(room, owner, { seat: 0 });
    enter(room, caller, { seat: 4 });
    enter(room, guest);
    await looks();
    await report(room, caller, { onCall: true });
    gone(room, caller);
    await looks();
    assert.equal((await take(room, owner, 4))[0], 200, 'sahip oturabilir');
    assert.equal((await take(room, owner, 0))[0], 200);
    const other = await signUp('Öteki');
    enter(room, other, { seat: 5 });
    await looks();
    await report(room, other, { onCall: true });
    await ok(call('POST', '/api/rooms/ban', { room, user: other.user.id, minutes: null }, owner.session), 'çıkarma');
    gone(room, other);
    await looks();
    assert.equal((await take(room, guest, 5))[0], 200);
  });

  test('tek yetkili aramada kopunca oda kapanma sayımı başlamaz; arama bitip dönmezse başlar', async () => {
    const owner = await signUp('Sahip');
    const guest = await signUp('Misafir');
    const room = await openRoom(owner);
    enter(room, owner, { seat: 0 });
    enter(room, guest);
    await looks();
    await report(room, owner, { onCall: true });
    gone(room, owner);
    await looks();
    assert.equal((await rowOf(room)).no_staff_since, null, 'aramadaki yetkili odada sayılır');
    await report(room, owner, { onCall: false });
    assert.ok(await until(async () => (await rowOf(room)).no_staff_since !== null), 'arama bitince kural geri gelir');
    // A resting room isn't opened by someone who isn't in it.
    await h.sql.query('UPDATE rooms SET paused_at = now() WHERE id = $1', [room]);
    await report(room, owner, { onCall: true });
    await looks();
    assert.notEqual((await rowOf(room)).paused_at, null);
  });

  test('odada kimse kalmasa da aramadakinin odası boş sayılmaz', async () => {
    const owner = await signUp('Sahip');
    const room = await openRoom(owner);
    await setLive({ room_empty_close_on: 1 });
    enter(room, owner, { seat: 0 });
    await looks();
    await report(room, owner, { onCall: true });
    voice.delete(`oda-${room}`);
    await looks();
    assert.equal((await rowOf(room)).empty_since, null);
    await report(room, owner, { onCall: false });
    assert.ok(await until(async () => (await rowOf(room)).empty_since !== null));
    await setLive({ room_empty_close_on: null });
  });

  test('dolu odaya aramadan dönen girer, yeni gelen giremez', async () => {
    const owner = await signUp('Sahip');
    const caller = await signUp('Arayan');
    const fresh = await signUp('Yeni');
    const room = await openRoom(owner);
    await h.sql.query(`UPDATE rooms SET rules = coalesce(rules, '{}'::jsonb) || '{"limit":50}'::jsonb WHERE id = $1`, [room]);
    enter(room, owner, { seat: 0 });
    enter(room, caller, { seat: 2 });
    await report(room, caller, { onCall: true });
    // Someone who never was in the room can't say it to get in.
    await report(room, fresh, { onCall: true });
    for (let i = 0; i < 49; i++) voice.get(`oda-${room}`).set(`kisi-${i}`, { identity: `kisi-${i}`, name: '', joinedAt: '1', attributes: {}, tracks: [] });
    gone(room, caller);
    const token = (who) => call('GET', `/token?room=oda-${room}`, null, who.session);
    // The rooms' counts are read at most every few seconds.
    assert.ok(await until(async () => (await token(fresh))[0] === 403, 15_000), 'oda dolu');
    assert.equal((await token(caller))[0], 200);
  });

  test('"Aramada değilim": telefonun neyi arama sandığı günlüğe düşer, başka yazı düşmez', async () => {
    const owner = await signUp('Sahip');
    const room = await openRoom(owner);
    enter(room, owner, { seat: 0 });
    const from = h.logs.length;
    await report(room, owner, { notCall: 'kotu\nsatir' });
    await report(room, owner, { onCall: false, notCall: 'android mode 3 mics 7+1s sounds 1 ours true away false' });
    const line = () => h.logs.slice(from).filter((l) => l.startsWith('not on a call:'));
    assert.ok(await until(() => line().length > 0, 3000));
    assert.deepEqual(line(), [`not on a call: ${owner.user.id} android mode 3 mics 7+1s sounds 1 ours true away false`]);
  });

  test('söylemeyen eski uygulama eskisi gibi: raporda onCall yoksa hiçbir şey tutulmaz', async () => {
    const owner = await signUp('Sahip');
    const caller = await signUp('Arayan');
    const guest = await signUp('Misafir');
    const room = await openRoom(owner);
    enter(room, owner, { seat: 0 });
    enter(room, caller, { seat: 4 });
    enter(room, guest);
    await looks();
    await report(room, caller, {});
    gone(room, caller);
    await looks();
    assert.equal((await take(room, guest, 4))[0], 200);
  });
});
