// A room's mics against a fake LiveKit that keeps its rooms and people (rooms.mjs, room-social.mjs, live.mjs): one
// mic holds one person whoever seats them (a phone taking it, staff moving someone, staff letting someone up from the
// mic queue, an accepted mic invite), also when two of these come at the same moment; a locked mic holds nobody. A
// Sahne room starts with its mic queue on (and migration 216 turns it on for one opened before).
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const lkCalls = [];
// LiveKit's rooms: name → Map(identity → { identity, attributes, permission }).
const voice = new Map();
/** ListParticipants answers this late (ms), with the mics as they were when it was asked. */
let listDelay = 0;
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
      case 'ListParticipants': {
        const list = structuredClone([...(people?.values() ?? [])]);
        if (!listDelay) return send(200, { participants: list });
        return void setTimeout(() => send(200, { participants: list }), listDelay);
      }
      case 'GetParticipant':
        return p ? send(200, p) : send(404, { code: 'not_found' });
      case 'UpdateParticipant':
        if (!p) return send(404, { code: 'not_found' });
        // LiveKit merges attributes; an empty value deletes one. A permission replaces the whole permission.
        for (const [k, v] of Object.entries(b.attributes ?? {}))
          if (v === '') delete p.attributes[k];
          else p.attributes[k] = v;
        if (b.permission) p.permission = b.permission;
        return send(200, p);
      default:
        return send(200, {});
    }
  });
});
// A port the system gives: a fixed one above 32768 may be an outgoing connection's on Linux.
await new Promise((r) => lk.listen(0, '127.0.0.1', r));
after(() => new Promise((r) => (lk.closeAllConnections?.(), lk.close(r))));

const h = startApi({ LIVEKIT_API_URL: `http://127.0.0.1:${lk.address().port}` });
const { call, signUp } = h;

const ok = async (p, what = 'istek') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const refused = async (p, status, re) => {
  const [st, j] = await p;
  assert.equal(st, status, JSON.stringify(j));
  if (re) assert.match(j.error, re);
  return j;
};
const openRoom = async (owner, extra = {}) => (await ok(call('POST', '/api/rooms', { title: `Oda ${rnd(2)}`, ...extra }, owner.session), 'oda')).room.id;
/** Someone connected to the room's voice with a seat-bound token (the newer app), on mic `seat` or none. */
const enter = (room, who, seat = null) => {
  const name = `oda-${room}`;
  if (!voice.has(name)) voice.set(name, new Map());
  const attributes = { seats: '1', ...(seat === null ? {} : { seat: String(seat) }) };
  voice.get(name).set(who.user.id, { identity: who.user.id, name: who.user.name, attributes, permission: { canSubscribe: true, canPublish: seat !== null, canPublishData: true } });
};
const seatOf = (room, who) => voice.get(`oda-${room}`)?.get(who.user.id)?.attributes.seat ?? null;
/** Who sits on mic `seat` now, as LiveKit has it. */
const onMic = (room, seat) => [...(voice.get(`oda-${room}`)?.values() ?? [])].filter((p) => p.attributes.seat === String(seat)).map((p) => p.identity);
const updatesOf = (from, who) => lkCalls.slice(from).filter((c) => c.method === 'UpdateParticipant' && c.body.identity === who.user.id);
const waiting = async (room, who) => (await h.sql.query('SELECT 1 FROM room_mic_queue WHERE room_id = $1 AND user_id = $2', [room, who.user.id])).rowCount > 0;

/** A room with the mic queue on, its owner on mic 0 and an admin in the voice room. */
async function queueRoom(tag) {
  const owner = await signUp(`${tag} Sahip`);
  const admin = await signUp(`${tag} Yönetici`);
  const room = await openRoom(owner);
  await ok(call('POST', '/api/rooms/admin', { room, user: admin.user.id }, owner.session), 'yönetici');
  await ok(call('POST', '/api/rooms/update', { id: room, micQueue: true }, owner.session), 'kuyruk');
  enter(room, owner, 0);
  enter(room, admin);
  return { owner, admin, room };
}

describe('Bir mikrofonda bir kişi', () => {
  test('yetkili dolu ya da kilitli mikrofona taşıyamaz, kuyruktan alamaz; kişinin kendi mikrofonu ve boş mikrofon olur', async () => {
    const { owner, admin, room } = await queueRoom('Dolu');
    const sitting = await signUp('Oturan');
    const moved = await signUp('Taşınan');
    const hand = await signUp('El Kaldıran');
    enter(room, sitting, 3);
    enter(room, moved);
    enter(room, hand);

    const from = lkCalls.length;
    await refused(call('POST', '/api/rooms/seat', { room, action: 'move', user: moved.user.id, seat: 3 }, admin.session), 409, /dolu/);
    await ok(call('POST', '/api/rooms/seat', { room, action: 'lock', seat: 5 }, owner.session), 'kilit');
    await refused(call('POST', '/api/rooms/seat', { room, action: 'move', user: moved.user.id, seat: 5 }, admin.session), 409, /kilitli/);
    assert.equal(updatesOf(from, moved).length, 0, 'hiçbir şey yazılmadı');
    assert.deepEqual(onMic(room, 3), [sitting.user.id]);
    // The mic they already sit on, or a free one: as before.
    await ok(call('POST', '/api/rooms/seat', { room, action: 'move', user: sitting.user.id, seat: 3 }, admin.session), 'kendi mikrofonu');
    await ok(call('POST', '/api/rooms/seat', { room, action: 'move', user: moved.user.id, seat: 4 }, admin.session), 'boş mikrofon');
    assert.equal(seatOf(room, moved), '4');

    // Up from the mic queue: a taken mic is refused and they keep waiting; a free one seats them.
    await ok(call('POST', '/api/rooms/queue', { room, action: 'join' }, hand.session), 'el kaldır');
    const before = lkCalls.length;
    await refused(call('POST', '/api/rooms/queue', { room, action: 'approve', user: hand.user.id, seat: 4 }, admin.session), 409, /doldu/);
    assert.equal(updatesOf(before, hand).length, 0);
    assert.equal(await waiting(room, hand), true, 'kuyrukta bekler');
    assert.deepEqual((await ok(call('POST', '/api/rooms/queue', { room, action: 'approve', user: hand.user.id, seat: 6 }, admin.session), 'onay')).queue, []);
    assert.equal(seatOf(room, hand), '6');
    const audits = await h.sql.query("SELECT action FROM sanction_audit_logs WHERE action LIKE 'room_seat_%' AND detail->>'room' = $1 ORDER BY id", [room]);
    assert.deepEqual(audits.rows.map((r) => r.action), ['room_seat_lock', 'room_seat_move', 'room_seat_move', 'room_seat_move'], 'yalnız yapılanlar kayıtlı');
  });

  test('iki yetkili aynı boş mikrofonu aynı anda verirse yalnız biri oturur', async () => {
    const { owner, admin, room } = await queueRoom('Aynı An');
    const a = await signUp('Birinci El');
    const b = await signUp('İkinci El');
    enter(room, a);
    enter(room, b);
    await ok(call('POST', '/api/rooms/queue', { room, action: 'join' }, a.session), 'a');
    await ok(call('POST', '/api/rooms/queue', { room, action: 'join' }, b.session), 'b');
    const answers = await Promise.all([
      call('POST', '/api/rooms/queue', { room, action: 'approve', user: a.user.id, seat: 2 }, owner.session),
      call('POST', '/api/rooms/queue', { room, action: 'approve', user: b.user.id, seat: 2 }, admin.session),
    ]);
    assert.deepEqual(answers.map(([st]) => st).sort(), [200, 409], JSON.stringify(answers.map(([, j]) => j)));
    assert.equal(onMic(room, 2).length, 1, 'mikrofonda tek kişi');
    const late = answers[0][0] === 409 ? a : b;
    assert.equal(await waiting(room, late), true, 'geç kalan kuyrukta bekler');
  });

  test('mikrofona geçme ile yetkili taşıması, kuyruk onayı ya da davet kabulü aynı anda aynı mikrofona: yalnız biri oturur', async () => {
    const { owner, admin, room } = await queueRoom('Yarış');
    // Members already on a mic move to another without asking, also with the queue on.
    const takers = await Promise.all([1, 2, 3].map((n) => signUp(`Oturan ${n}`)));
    takers.forEach((t, i) => enter(room, t, i + 1));
    const hand = await signUp('Sıradaki');
    const moved = await signUp('Yetkilinin Taşıdığı');
    const guest = await signUp('Davetli');
    for (const x of [hand, moved, guest]) enter(room, x);
    await ok(call('POST', '/api/rooms/queue', { room, action: 'join' }, hand.session), 'el kaldır');
    const { invite } = await ok(call('POST', '/api/rooms/invite', { room, user: guest.user.id, seat: 7 }, owner.session), 'davet');

    // Each race on its own mic, all of them looked at in the end: [what, answers, people on the mic].
    const seen = [];
    const race = async (seat, taker, other, what) => {
      const answers = await Promise.all([call('POST', '/api/rooms/seat', { room, action: 'take', seat }, taker.session), other()]);
      seen.push([what, answers.map(([st, j]) => (st === 200 ? 200 : `${st} ${j.error}`)), onMic(room, seat).length]);
    };
    // LiveKit answers slowly: without one turn per room, both would find the mic free.
    listDelay = 150;
    try {
      await race(5, takers[0], () => call('POST', '/api/rooms/queue', { room, action: 'approve', user: hand.user.id, seat: 5 }, admin.session), 'kuyruk onayı');
      await race(6, takers[1], () => call('POST', '/api/rooms/seat', { room, action: 'move', user: moved.user.id, seat: 6 }, admin.session), 'taşıma');
      await race(7, takers[2], () => call('POST', '/api/rooms/invite/answer', { id: invite.id, accept: true }, guest.session), 'davet kabulü');
    } finally {
      listDelay = 0;
    }
    for (const [what, answers, people] of seen) {
      assert.equal(answers.filter((x) => x === 200).length, 1, `${what}: ${JSON.stringify(seen)}`);
      assert.match(String(answers.find((x) => x !== 200)), /^409 .*(dolu|doldu)/, what);
      assert.equal(people, 1, `${what}: mikrofonda tek kişi`);
    }
  });

  test('oda sahibinin mikrofonuna (0) davet: sahip orada değilken gider, kabul eden oturur; sahibe ayrılmışsa gitmez', async () => {
    const { admin, owner, room } = await queueRoom('Sıfır');
    voice.get(`oda-${room}`).delete(owner.user.id);
    const guest = await signUp('Sıfır Davetli');
    enter(room, guest);
    const { invite } = await ok(call('POST', '/api/rooms/invite', { room, user: guest.user.id, seat: 0 }, admin.session), 'davet');
    assert.equal(invite.seat, 0);
    const done = await ok(call('POST', '/api/rooms/invite/answer', { id: invite.id, accept: true }, guest.session), 'kabul');
    assert.deepEqual([done.invite.status, done.invite.seat], ['accepted', 0]);
    assert.deepEqual(onMic(room, 0), [guest.user.id]);

    // An invite for any mic, taken on mic 0.
    voice.get(`oda-${room}`).delete(guest.user.id);
    const other = await signUp('Sıfır Herhangi');
    enter(room, other);
    const any = await ok(call('POST', '/api/rooms/invite', { room, user: other.user.id }, admin.session), 'genel davet');
    const took = await ok(call('POST', '/api/rooms/invite/answer', { id: any.invite.id, accept: true, seat: 0 }, other.session), 'genel davet kabulü');
    assert.deepEqual([took.invite.status, took.invite.seat], ['accepted', 0]);

    voice.get(`oda-${room}`).delete(other.user.id);
    const third = await signUp('Sıfır Ayrılmış');
    enter(room, third);
    await ok(call('POST', '/api/rooms/update', { id: room, rules: { ownerSeatOnly: true } }, owner.session), 'kural');
    await refused(call('POST', '/api/rooms/invite', { room, user: third.user.id, seat: 0 }, admin.session), 400, /oda sahibine ayrılmış/);
  });

  test('davete iki kez birden "Kabul" dokunuşu: ikisi de kabul edildi der, kişi bir kez oturur', async () => {
    const { owner, room } = await queueRoom('Çift Dokunuş');
    const guest = await signUp('Çift Davetli');
    enter(room, guest);
    const { invite } = await ok(call('POST', '/api/rooms/invite', { room, user: guest.user.id, seat: 4 }, owner.session), 'davet');
    const from = lkCalls.length;
    // LiveKit answers slowly: both taps pass the check before the turn and wait for it.
    listDelay = 150;
    let answers;
    try {
      answers = await Promise.all([1, 2].map(() => call('POST', '/api/rooms/invite/answer', { id: invite.id, accept: true }, guest.session)));
    } finally {
      listDelay = 0;
    }
    assert.deepEqual(answers.map(([st, j]) => [st, j.invite?.status ?? j.error]), [[200, 'accepted'], [200, 'accepted']]);
    assert.deepEqual(onMic(room, 4), [guest.user.id]);
    assert.equal(updatesOf(from, guest).length, 1, 'mikrofon bir kez yazıldı');
    // Answered: a later tap is told so, and nothing moves.
    await refused(call('POST', '/api/rooms/invite/answer', { id: invite.id, accept: true }, guest.session), 409, /artık geçerli değil/);
    assert.equal(updatesOf(from, guest).length, 1);
  });
});

describe('Sahne odası', () => {
  test('mikrofon kuyruğu açık başlar: dinleyici el kaldırır, doğrudan mikrofona geçemez; diğer odalar kapalı başlar', async () => {
    const owner = await signUp('Sahne Sahibi');
    const listener = await signUp('Dinleyici');
    const made = await ok(call('POST', '/api/rooms', { title: 'Sahne', roomType: 'stage' }, owner.session), 'sahne');
    assert.equal(made.room.micQueue, true);
    const room = made.room.id;
    assert.equal((await ok(call('GET', `/api/room?id=${room}`, null, listener.session), 'oda')).room.micQueue, true);
    enter(room, owner, 0);
    enter(room, listener);
    await refused(call('POST', '/api/rooms/seat', { room, action: 'take', seat: 2 }, listener.session), 409, /sırayla/);
    assert.equal(seatOf(room, listener), null);
    await ok(call('POST', '/api/rooms/queue', { room, action: 'join' }, listener.session), 'el kaldır');
    await refused(call('POST', '/api/rooms/update', { id: room, micQueue: false }, owner.session), 400, /hep açık/);

    const other = await signUp('Sohbet Sahibi');
    assert.equal((await ok(call('POST', '/api/rooms', { title: 'Sohbet' }, other.session), 'sohbet')).room.micQueue, false);
  });

  test('216: kuyruğu kapalı açılmış Sahne odasının kuyruğu açılır; kapanmış oda ve başka tür değişmez', async () => {
    const [a, b, c] = await Promise.all(['Eski Sahne', 'Kapalı Sahne', 'Eski Sohbet'].map((n) => signUp(n)));
    const open = await openRoom(a, { roomType: 'stage' });
    const closed = await openRoom(b, { roomType: 'stage' });
    const chat = await openRoom(c);
    // As POST /api/rooms left them before.
    await h.sql.query('UPDATE rooms SET mic_queue = false WHERE id = ANY($1::uuid[])', [[open, closed, chat]]);
    await h.sql.query('UPDATE rooms SET closed_at = now() WHERE id = $1', [closed]);
    const dir = path.join(import.meta.dirname, '..', 'migrations');
    const file = fs.readdirSync(dir).find((f) => f.startsWith('216_'));
    assert.ok(file, '216 migration');
    await h.sql.query(fs.readFileSync(path.join(dir, file), 'utf8'));
    const rows = await h.sql.query('SELECT id, mic_queue FROM rooms WHERE id = ANY($1::uuid[])', [[open, closed, chat]]);
    assert.deepEqual(Object.fromEntries(rows.rows.map((r) => [r.id, r.mic_queue])), { [open]: true, [closed]: false, [chat]: false });
    const listener = await signUp('Sahne Dinleyicisi');
    enter(open, listener);
    await refused(call('POST', '/api/rooms/seat', { room: open, action: 'take', seat: 2 }, listener.session), 409, /sırayla/);
  });
});

/** The server's packets to room `room` since call `from` (live.mjs roomPacket: SendData, base64 JSON). */
const packetsOf = (room, from) =>
  lkCalls
    .slice(from)
    .filter((c) => c.method === 'SendData' && c.body.room === `oda-${room}`)
    .map((c) => JSON.parse(Buffer.from(c.body.data, 'base64').toString()));

describe('Taçlı 1. koltuk (14 Ara 2026)', () => {
  test('herkes oturur; sahip koltuğa kendi dokununca oturan boş mikrofona, boş yoksa Balkona geçer ve haber alır', async () => {
    const owner = await signUp('Taç Sahip');
    const guest = await signUp('Taç Misafir');
    const other = await signUp('Taç Öteki');
    const room = await openRoom(owner);
    enter(room, owner);
    enter(room, guest);
    enter(room, other, 4);

    assert.equal((await ok(call('POST', '/api/rooms/seat', { room, action: 'take', seat: 0 }, guest.session), 'misafir oturur')).seat, 0);
    assert.deepEqual(onMic(room, 0), [guest.user.id]);
    // Someone else than the owner: full is full.
    await refused(call('POST', '/api/rooms/seat', { room, action: 'take', seat: 0 }, other.session), 409, /dolu/);

    // The owner taps it: the guest goes to the free mic the owner's phone asked for.
    let from = lkCalls.length;
    assert.equal((await ok(call('POST', '/api/rooms/seat', { room, action: 'take', seat: 0, bump: 2 }, owner.session), 'sahip')).seat, 0);
    assert.deepEqual([onMic(room, 0), seatOf(room, guest)], [[owner.user.id], '2']);
    assert.deepEqual(packetsOf(room, from), [{ type: 'ownerSeat', user: guest.user.id, seat: 2 }]);

    // A mic asked for that is taken (or locked, or 0, or none): the Balkon.
    await ok(call('POST', '/api/rooms/seat', { room, action: 'leave' }, owner.session), 'sahip iner');
    await ok(call('POST', '/api/rooms/seat', { room, action: 'take', seat: 0 }, guest.session), 'misafir yine oturur');
    from = lkCalls.length;
    await ok(call('POST', '/api/rooms/seat', { room, action: 'take', seat: 0, bump: 4 }, owner.session), 'sahip yine');
    assert.deepEqual([onMic(room, 0), seatOf(room, guest), seatOf(room, other)], [[owner.user.id], null, '4']);
    assert.deepEqual(packetsOf(room, from), [{ type: 'ownerSeat', user: guest.user.id, seat: null }]);

    // The mic the owner leaves counts as free.
    await ok(call('POST', '/api/rooms/seat', { room, action: 'take', seat: 3 }, owner.session), 'sahip 3e');
    await ok(call('POST', '/api/rooms/seat', { room, action: 'take', seat: 0 }, guest.session), 'misafir 0a');
    await ok(call('POST', '/api/rooms/seat', { room, action: 'take', seat: 0, bump: 3 }, owner.session), 'yer değiştir');
    assert.deepEqual([seatOf(room, owner), seatOf(room, guest)], ['0', '3']);
  });

  test('yönetici 1. koltuğa taşır, davet eder, kilitler; kilitliye kimse oturamaz', async () => {
    const { owner, admin, room } = await queueRoom('Taç Yetki');
    await ok(call('POST', '/api/rooms/update', { id: room, micQueue: false }, owner.session), 'kuyruk kapalı');
    const guest = await signUp('Taç Taşınan');
    enter(room, guest);
    await ok(call('POST', '/api/rooms/seat', { room, action: 'leave' }, owner.session), 'sahip iner');
    await ok(call('POST', '/api/rooms/seat', { room, action: 'move', user: guest.user.id, seat: 0 }, admin.session), 'taşı');
    assert.equal(seatOf(room, guest), '0');
    await ok(call('POST', '/api/rooms/seat', { room, action: 'remove', user: guest.user.id }, admin.session), 'indir');
    assert.deepEqual((await ok(call('POST', '/api/rooms/seat', { room, action: 'lock', seat: 0 }, admin.session), 'kilit')).lockedSeats, [0]);
    await refused(call('POST', '/api/rooms/seat', { room, action: 'take', seat: 0 }, guest.session), 409, /kilitli/);
    // The owner sitting on their locked mic 1 lifts its lock (15 Dec 2026, rooms.mjs unlockCrown; test/sahip-kurallari).
    assert.equal((await ok(call('POST', '/api/rooms/seat', { room, action: 'take', seat: 0 }, owner.session), 'sahip kilitliye')).seat, 0);
  });

  test('"1. koltuk yalnız bana" açıkken başkası oturamaz, taşınamaz; sahip oturur', async () => {
    const owner = await signUp('Yalnız Sahip');
    const guest = await signUp('Yalnız Misafir');
    const room = await openRoom(owner);
    const r = await ok(call('POST', '/api/rooms/update', { id: room, rules: { ownerSeatOnly: true } }, owner.session), 'ayar');
    assert.equal(r.room.rules.ownerSeatOnly, true);
    enter(room, owner);
    enter(room, guest);
    await refused(call('POST', '/api/rooms/seat', { room, action: 'take', seat: 0 }, guest.session), 400, /oda sahibine/);
    await refused(call('POST', '/api/rooms/seat', { room, action: 'move', user: guest.user.id, seat: 0 }, owner.session), 400, /oda sahibine/);
    assert.equal((await ok(call('POST', '/api/rooms/seat', { room, action: 'take', seat: 0 }, owner.session), 'sahip')).seat, 0);
    // An admin may not change it: the owner's alone.
    const admin = await signUp('Yalnız Yönetici');
    await ok(call('POST', '/api/rooms/admin', { room, user: admin.user.id }, owner.session), 'yönetici');
    await refused(call('POST', '/api/rooms/update', { id: room, rules: { ownerSeatOnly: false } }, admin.session), 403);
  });
});
