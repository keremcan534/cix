// DJ modu (dj-live.mjs): only the room's owner and its DJs turn it on, on a mic in the voice room, one at a time in a
// room (dj_live_per_room), never while it is off (dj_live_kbps 0) or the room closed; on and off write the `dj`
// attribute in LiveKit; a DJ taken off the DJs or made admin is taken out of it. A fake LiveKit holds who is in the
// room, on which mic and with which attributes, and records what the API asks of it.
// Telefon sesi (source 'phone'): the owner, admins and DJs give the room what their phone plays, in the same places; one
// music at a time with the room's list and its YouTube screen, by the music's ranks.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { rnd, startApi } from './harness.mjs';

const lkCalls = [];
/** LiveKit room name → identity → attributes. */
const rooms = new Map();
const LK_PORT = 23000 + (process.pid % 900);
const lk = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    const method = req.url.split('/').pop();
    const b = JSON.parse(body || '{}');
    lkCalls.push({ method, body: b });
    const people = rooms.get(b.room);
    if (method === 'ListParticipants') {
      const participants = [...(people ?? new Map())].map(([identity, attributes]) => ({ identity, attributes }));
      return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ participants }));
    }
    if (method === 'UpdateParticipant') {
      const p = people?.get(b.identity);
      if (!p) return res.writeHead(404).end('{}');
      Object.assign(p, b.attributes ?? {});
    }
    res.writeHead(200, { 'content-type': 'application/json' }).end('{}');
  });
});
await new Promise((r) => lk.listen(LK_PORT, '127.0.0.1', r));
after(() => new Promise((r) => (lk.closeAllConnections?.(), lk.close(r))));

const h = startApi({ LIVEKIT_API_URL: `http://127.0.0.1:${LK_PORT}` });
const { call, signUp } = h;
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const status = async (p) => (await p)[0];
/** Someone in the LiveKit room, on mic `seat` (null: listening). */
const enter = (room, who, seat = null) => {
  const name = `oda-${room}`;
  if (!rooms.has(name)) rooms.set(name, new Map());
  rooms.get(name).set(who.user.id, { seat: seat === null ? '' : String(seat) });
};
const attr = (room, who) => rooms.get(`oda-${room}`)?.get(who.user.id)?.dj ?? '';
const djLive = (room, who, on) => call('POST', '/api/rooms/dj-live', { room, on }, who.session);
const view = (room, who) => ok(call('GET', `/api/rooms/dj-live?room=${room}`, null, who.session), 'durum');

describe('DJ modu', () => {
  test('kim açar: sahip ve DJ’ler, mikrofonda; yönetici ve dinleyici açamaz', async () => {
    const owner = await signUp('DJ Odası');
    const dj = await signUp('Dj Mikser');
    const admin = await signUp('Oda Yöneticisi');
    const guest = await signUp('Dinleyici');
    const room = (await ok(call('POST', '/api/rooms', { title: `DJ ${rnd(2)}` }, owner.session), 'oda')).room.id;
    await ok(call('POST', '/api/rooms/admin', { room, user: admin.user.id }, owner.session), 'yönetici');
    await ok(call('POST', '/api/rooms/dj', { room, user: dj.user.id, dj: true }, owner.session), 'dj');

    assert.equal((await view(room, guest)).may, false, 'dinleyici');
    assert.equal((await view(room, admin)).may, false, 'yönetici DJ değil');
    const v = await view(room, dj);
    assert.deepEqual([v.may, v.on, v.kbps, v.perRoom, v.live], [true, false, 96, 1, []]);

    assert.equal(await status(djLive(room, dj, true)), 409, 'odada değil');
    enter(room, dj);
    assert.equal(await status(djLive(room, dj, true)), 409, 'mikrofonda değil');
    enter(room, guest, 2);
    assert.equal(await status(djLive(room, guest, true)), 403, 'dinleyici mikrofonda olsa da');
    enter(room, admin, 3);
    assert.equal(await status(djLive(room, admin, true)), 403, 'yönetici');
    assert.equal(await status(call('POST', '/api/rooms/dj-live', { room, on: 'evet' }, dj.session)), 400);

    enter(room, dj, 1);
    assert.deepEqual(await ok(djLive(room, dj, true), 'aç'), { on: true, kbps: 96 });
    assert.equal(attr(room, dj), '1');
    const now = await view(room, guest);
    assert.equal(now.live.length, 1);
    assert.equal(now.live[0].name, 'Dj Mikser');
    assert.match(now.live[0].publicNo, /^\d{8}$/, 'uygulama ID’si');
    assert.equal((await view(room, dj)).on, true);

    // Someone who may not writes their own attribute (a phone can): not counted, not listed.
    rooms.get(`oda-${room}`).get(guest.user.id).dj = '1';
    assert.equal((await view(room, owner)).live.length, 1);

    // One at a time: the owner waits for the DJ.
    enter(room, owner, 0);
    assert.equal(await status(djLive(room, owner, true)), 409, 'odada başka DJ canlı');
    assert.deepEqual(await ok(djLive(room, dj, false), 'kapat'), { on: false, kbps: 96 });
    assert.equal(attr(room, dj), '');
    await ok(djLive(room, owner, true), 'sahip açar');
    assert.equal(attr(room, owner), '1');
    // Off is always allowed, even for someone who never may (it only clears their attribute).
    await ok(djLive(room, guest, false), 'kapatmak serbest');
    assert.equal(attr(room, guest), '');
  });

  test('DJ’likten alınan ya da yönetici yapılan DJ modundan çıkar; kapalı oda ve kapalı ayar', async () => {
    const owner = await signUp('İkinci Oda');
    const dj = await signUp('Dj Bir');
    const dj2 = await signUp('Dj İki');
    const room = (await ok(call('POST', '/api/rooms', { title: `DJ ${rnd(2)}` }, owner.session), 'oda')).room.id;
    for (const p of [dj, dj2]) await ok(call('POST', '/api/rooms/dj', { room, user: p.user.id, dj: true }, owner.session), 'dj');
    enter(room, dj, 1);
    enter(room, dj2, 2);

    await ok(djLive(room, dj, true), 'aç');
    await ok(call('POST', '/api/rooms/dj', { room, user: dj.user.id, dj: false }, owner.session), 'DJ’likten al');
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(attr(room, dj), '', 'DJ’likten alınınca kapandı');
    assert.equal(await status(djLive(room, dj, true)), 403, 'artık DJ değil');

    await ok(djLive(room, dj2, true), 'ikinci DJ açar');
    await ok(call('POST', '/api/rooms/admin', { room, user: dj2.user.id }, owner.session), 'yönetici yap');
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(attr(room, dj2), '', 'yönetici yapılınca DJ modundan çıktı');

    // The owners turn DJ modu off in Canlı ayarlar: nobody may turn it on.
    const admin = await signUp('Merkez');
    await h.sql.query("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
    const settings = async (changes) => {
      const v = await ok(call('GET', '/api/admin/live-settings', null, admin.session), 'ayarlar');
      await ok(call('POST', '/api/admin/live-settings', { changes, reason: 'Test', baseV: v.v, confirm: true }, admin.session), 'ayar');
    };
    enter(room, owner, 0);
    await settings({ dj_live_kbps: 0 });
    assert.equal((await view(room, owner)).may, false);
    assert.equal(await status(djLive(room, owner, true)), 403, 'kapalı');
    await settings({ dj_live_kbps: 128, dj_live_per_room: 2 });
    assert.deepEqual(await ok(djLive(room, owner, true), 'açık'), { on: true, kbps: 128 });
    assert.equal((await view(room, owner)).perRoom, 2);
    await settings({ dj_live_kbps: 96, dj_live_per_room: 1 });

    // A closed room: no DJ modu (off still answers).
    await h.sql.query('UPDATE rooms SET closed_at = now() WHERE id = $1', [room]);
    assert.equal(await status(djLive(room, owner, true)), 410);
    await ok(djLive(room, owner, false), 'kapalı odada kapatmak');
    assert.equal((await view(room, owner)).may, false);
  });

  test('ses odasında kimse yoksa açılmaz', async () => {
    const owner = await signUp('Sunucusuz');
    const room = (await ok(call('POST', '/api/rooms', { title: `DJ ${rnd(2)}` }, owner.session), 'oda')).room.id;
    const calls = lkCalls.length;
    assert.equal(await status(djLive(room, owner, true)), 409, 'LiveKit odayı tanımıyor: odada değil');
    assert.ok(lkCalls.slice(calls).some((c) => c.method === 'ListParticipants'));
  });
});

describe('Telefon sesi', () => {
  const phone = (room, who, on = true) => call('POST', '/api/rooms/dj-live', { room, on, source: 'phone' }, who.session);
  const music = (room, who, body) => call('POST', '/api/rooms/music', { room, ...body }, who.session);
  const settle = () => new Promise((r) => setTimeout(r, 200));
  /** A song in this person's library (the upload itself is music.test.mjs's). */
  const song = async (who, title) => {
    const r = await h.sql.query("INSERT INTO music_tracks (owner, title, url, seconds, size) VALUES ($1, $2, 'https://cdn.test/x.mp3', 180, 1000) RETURNING id", [who.user.id, title]);
    return String(r.rows[0].id);
  };
  const house = async () => {
    const owner = await signUp('Telefon Odası');
    const room = (await ok(call('POST', '/api/rooms', { title: `Tel ${rnd(2)}` }, owner.session), 'oda')).room.id;
    const add = async (name, role) => {
      const p = await signUp(name);
      if (role === 'dj') await ok(call('POST', '/api/rooms/dj', { room, user: p.user.id, dj: true }, owner.session), 'dj');
      if (role === 'admin' || role === 'super') await ok(call('POST', '/api/rooms/admin', { room, user: p.user.id, ...(role === 'super' && { super: true }) }, owner.session), role);
      return p;
    };
    return { owner, room, add };
  };

  test('sahip, yönetici ve DJ verir; dinleyici veremez; mikrofonda olmak gerekir', async () => {
    const { owner, room, add } = await house();
    const [admin, dj, guest] = [await add('Yönetici Tel', 'admin'), await add('Dj Tel', 'dj'), await add('Dinleyici Tel')];
    assert.deepEqual((await view(room, admin)).phone, { may: true, on: false, open: true });
    assert.equal((await view(room, admin)).may, false, 'yönetici DJ modunu yine açamaz');
    assert.equal((await view(room, guest)).phone.may, false);
    assert.equal(await status(phone(room, admin)), 409, 'odada değil');
    enter(room, admin);
    assert.equal(await status(phone(room, admin)), 409, 'mikrofonda değil');
    enter(room, guest, 5);
    assert.equal(await status(phone(room, guest)), 403);
    assert.equal(await status(call('POST', '/api/rooms/dj-live', { room, on: true, source: 'tv' }, admin.session)), 400);

    enter(room, admin, 1);
    assert.deepEqual(await ok(phone(room, admin), 'aç'), { on: true, kbps: 96 });
    // Older apps read only "1": no "canlı DJ" for a phone's sound there.
    assert.equal(attr(room, admin), 'phone');
    const seen = await view(room, guest);
    assert.deepEqual(seen.live.map((x) => [x.name, x.phone]), [['Yönetici Tel', true]]);
    const mine = await view(room, admin);
    assert.deepEqual([mine.on, mine.phone.on], [false, true]);

    // One place in the room for both kinds, whoever came first.
    enter(room, dj, 2);
    enter(room, owner, 0);
    const [st, j] = await phone(room, dj);
    assert.equal(st, 409);
    assert.match(j.error, /başka birinin telefon sesi/);
    assert.equal(await status(djLive(room, dj, true)), 409, 'DJ modu da bekler');
    // Someone who may not writes the attribute by hand: not counted, not listed.
    await ok(phone(room, admin, false), 'kapat');
    assert.equal(attr(room, admin), '');
    rooms.get(`oda-${room}`).get(guest.user.id).dj = 'phone';
    assert.deepEqual((await view(room, owner)).live, []);
    await ok(djLive(room, dj, true), 'DJ modu açılır');
    assert.match((await phone(room, owner))[1].error, /başka bir DJ/);
  });

  test('yetkisi alınanın telefon sesi o anda durur; ayar kapalıyken açılmaz', async () => {
    const { owner, room, add } = await house();
    const [admin, dj] = [await add('Yön Bir', 'admin'), await add('Dj Üç', 'dj')];
    enter(room, admin, 1);
    enter(room, dj, 2);
    await ok(phone(room, admin), 'aç');
    await ok(call('POST', '/api/rooms/admin', { room, user: admin.user.id, admin: false }, owner.session), 'yöneticilikten al');
    await settle();
    assert.equal(attr(room, admin), '');
    assert.equal(await status(phone(room, admin)), 403);
    await ok(phone(room, dj), 'dj açar');
    await ok(call('POST', '/api/rooms/dj', { room, user: dj.user.id, dj: false }, owner.session), 'DJ’likten al');
    await settle();
    assert.equal(attr(room, dj), '');

    const boss = await signUp('Merkez Tel');
    await h.sql.query("UPDATE users SET role = 'admin' WHERE id = $1", [boss.user.id]);
    const set = async (changes) => {
      const v = await ok(call('GET', '/api/admin/live-settings', null, boss.session), 'ayarlar');
      await ok(call('POST', '/api/admin/live-settings', { changes, reason: 'Test', baseV: v.v, confirm: true }, boss.session), 'ayar');
    };
    enter(room, owner, 0);
    await set({ phone_sound_on: 0 });
    assert.deepEqual((await view(room, owner)).phone, { may: false, on: false, open: false });
    assert.equal(await status(phone(room, owner)), 403);
    assert.equal(await status(djLive(room, owner, true)), 200, 'DJ modu açık kalır');
    await ok(djLive(room, owner, false), 'kapat');
    await set({ phone_sound_on: 1, dj_live_kbps: 0 });
    assert.equal(await status(phone(room, owner)), 403, 'DJ modu kapalıysa bu da kapalı');
    await set({ dj_live_kbps: 96 });
  });

  test('odada aynı anda tek müzik: çalan parçanın ve YouTube ekranının üstüne açılmaz', async () => {
    const { owner, room, add } = await house();
    const dj = await add('Dj Dört', 'dj');
    enter(room, dj, 2);
    await ok(music(room, owner, { action: 'add', tracks: [await song(owner, 'Sahibin Parçası')] }), 'çal');
    const [st, j] = await phone(room, dj);
    assert.equal(st, 409);
    assert.match(j.error, /müzik çalıyor/);
    await ok(music(room, owner, { action: 'pause' }), 'duraklat');
    await ok(phone(room, dj), 'duraklatılınca açılır');
    await ok(phone(room, dj, false), 'kapat');
    await h.sql.query('UPDATE rooms SET video = $2 WHERE id = $1', [room, JSON.stringify({ id: 'x' })]);
    assert.match((await phone(room, dj))[1].error, /YouTube/);
  });

  test('telefon sesi çalarken: aynı ve üst yetkininkine dokunulmaz, üst yetki parça başlatınca durur, eklenen bekler', async () => {
    const { owner, room, add } = await house();
    // Room for a Süper Yönetici and two admins (room-rules ROOM_STAFF_CAPS).
    await h.sql.query('UPDATE users SET room_xp = 1000000000 WHERE id = $1', [owner.user.id]);
    const [sup, admin, admin2, dj] = [await add('Süper Y', 'super'), await add('Yön A', 'admin'), await add('Yön B', 'admin'), await add('Dj Beş', 'dj')];
    [sup, admin, admin2, dj].forEach((p, i) => enter(room, p, i + 1));
    await ok(phone(room, admin), 'yönetici telefonundan');

    // The same rank and a lower one can't start a song over it; what they add waits on the list.
    for (const p of [admin2, dj]) {
      const [st, j] = await music(room, p, { action: 'play', track: await song(p, 'Benimki') });
      assert.equal(st, 403);
      assert.match(j.error, /^Yön A şu an telefonundan çalıyor/);
    }
    const added = await ok(music(room, dj, { action: 'add', tracks: [await song(dj, 'Bekleyen')] }), 'ekle');
    assert.equal(added.music.startedAt, null, 'eklenen parça üstüne başlamaz');
    assert.equal(added.music.others.length, 1);
    assert.equal(await status(music(room, dj, { action: 'resume' })), 403);
    await settle();
    assert.equal(attr(room, admin), 'phone', 'hâlâ açık');

    // A higher rank starts a song: the phone's sound stops.
    const now = await ok(music(room, sup, { action: 'play', track: await song(sup, 'Süper Parça') }), 'üst yetki çalar');
    assert.equal(now.music.tracks[0].title, 'Süper Parça');
    await settle();
    assert.equal(attr(room, admin), '');

    // My own song over my own phone's sound: it stops too.
    await ok(music(room, sup, { action: 'stop' }), 'durdur');
    await ok(phone(room, admin), 'yeniden');
    await ok(music(room, admin, { action: 'play', track: await song(admin, 'Kendi Parçam') }), 'kendi parçası');
    await settle();
    assert.equal(attr(room, admin), '');
  });

  test('YouTube ekranı da aynı sırayla açılır: aynı yetki açamaz, üst yetki açınca telefon sesi durur', async () => {
    const { owner, room, add } = await house();
    await h.sql.query('UPDATE users SET room_xp = 1000000000 WHERE id = $1', [owner.user.id]);
    const [admin, admin2] = [await add('Yön C', 'admin'), await add('Yön D', 'admin')];
    [admin, admin2].forEach((p, i) => enter(room, p, i + 1));
    const screen = (who, position = 0) => call('POST', '/api/rooms/video', { room, video: { videoId: 'dQw4w9WgXcQ', status: 'playing', position } }, who.session);
    await ok(phone(room, admin), 'yönetici telefonundan');
    const [st, j] = await screen(admin2);
    assert.equal(st, 403);
    assert.match(j.error, /^Yön C şu an telefonundan çalıyor/);
    await settle();
    assert.equal(attr(room, admin), 'phone');
    await ok(screen(owner), 'sahip açar');
    await settle();
    assert.equal(attr(room, admin), '');
    // The open screen itself is run as before: no rank is asked, and LiveKit isn't asked who is there.
    lkCalls.length = 0;
    await ok(screen(admin2, 40), 'ileri sar');
    assert.ok(!lkCalls.some((c) => c.method === 'ListParticipants'));
  });
});
