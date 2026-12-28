// A room needs its staff (room-autoclose.mjs) against a real Postgres and a fake LiveKit's API: the count starts when
// neither the owner nor an admin is in the voice room and stops when one comes; after the live minutes the phones get
// the notice, the voice room ends and the room rests (its settings, admins and members kept): only its staff get a
// voice token and their coming opens it again. While the count runs the people in the room are told once how many
// minutes are left ('closing'). What LiveKit can't answer restarts the count; nothing closes on it.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';

import { rnd, startApi } from './harness.mjs';

const lkCalls = [];
// The voice rooms LiveKit has open: name → identities in it; and whether it answers.
const voice = new Map();
let failList = false;
let failSend = false;
const failPeople = new Set();
const LK_PORT = 27000 + (process.pid % 900);
const lk = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    const method = req.url.split('/').pop();
    const b = JSON.parse(body || '{}');
    lkCalls.push({ method, body: b });
    const send = (status, j) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(j));
    if (method === 'ListRooms') return failList ? send(500, {}) : send(200, { rooms: [...voice].map(([name, ids]) => ({ name, num_participants: ids.length })) });
    if (method === 'ListParticipants') {
      if (failPeople.has(b.room)) return send(500, {});
      return send(200, { participants: (voice.get(b.room) ?? []).map((identity) => ({ identity, attributes: {} })) });
    }
    if (method === 'SendData' && failSend) return send(500, {});
    if (method === 'DeleteRoom') voice.delete(b.room);
    send(200, {});
  });
});
await new Promise((r) => lk.listen(LK_PORT, '127.0.0.1', r));
after(() => new Promise((r) => (lk.closeAllConnections?.(), lk.close(r))));

// SEAT_SETTLE_MS 0: that timer lists the voice rooms too, and `sweeps` counts those lists as the staff sweep's.
const h = startApi({ LIVEKIT_API_URL: `http://127.0.0.1:${LK_PORT}`, ROOM_STAFF_SWEEP_MS: '150', SEAT_SETTLE_MS: '0', ROOM_CLOSE_NOTICE_MS: '30' });
const { call, signUp } = h;
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const until = async (fn, ms = 4000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, 25));
  }
  return false;
};
const rowOf = async (room) => (await h.sql.query('SELECT no_staff_since, paused_at, closed_at FROM rooms WHERE id = $1', [room])).rows[0];
const emptySince = async (room) => (await h.sql.query('SELECT empty_since FROM rooms WHERE id = $1', [room])).rows[0].empty_since;
const emptyAgo = (room, minutes) => h.sql.query('UPDATE rooms SET empty_since = now() - make_interval(mins => $2) WHERE id = $1', [room, minutes]);
/** Waits for two whole sweeps after now. */
const sweeps = async () => {
  const n = lkCalls.filter((c) => c.method === 'ListRooms').length;
  assert.ok(await until(() => lkCalls.filter((c) => c.method === 'ListRooms').length >= n + 2), 'tarama dönmüyor');
};
const token = (s, room) => call('GET', `/token?room=oda-${room}`, null, s.session);
const listed = async (s, room) => (await ok(call('GET', '/api/rooms', null, s.session), 'liste')).rooms.some((r) => r.id === room);
const packets = (from) =>
  lkCalls
    .slice(from)
    .filter((c) => c.method === 'SendData')
    .map((c) => JSON.parse(Buffer.from(c.body.data, 'base64').toString('utf8')));
let admin;
async function setLive(changes) {
  admin ??= await h.account('Yönetici', 'admin');
  const [, view] = await call('GET', '/api/admin/live-settings', null, admin.session);
  const [st, j] = await call('POST', '/api/admin/live-settings', { changes, reason: 'Oda kapanma testi', baseV: view.v, confirm: true }, admin.session);
  assert.equal(st, 200, j.error);
}
const ago = (room, minutes) => h.sql.query('UPDATE rooms SET no_staff_since = now() - make_interval(mins => $2) WHERE id = $1', [room, minutes]);

// LiveKit's signed webhook (as launch.test.mjs).
const sign = (body) => {
  const b64 = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const hp = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ iss: 'testkey', nbf: now - 5, exp: now + 300, sha256: crypto.createHash('sha256').update(body).digest('base64') })}`;
  return `${hp}.${crypto.createHmac('sha256', 'testsecret').update(hp).digest('base64url')}`;
};
const hook = (event, extra) => {
  const body = JSON.stringify({ event, id: `EV_${rnd(4)}`, createdAt: String(Math.floor(Date.now() / 1000)), ...extra });
  return call('POST', '/api/livekit/webhook', body, null, { authorization: sign(body), 'content-type': 'application/webhook+json' });
};

describe('Yetkilisiz oda', () => {
  let owner, mod, guest, room, name;
  test('sahip ya da yönetici odadayken sayılmaz; ikisi de yokken sayım başlar', async () => {
    owner = await signUp('Oda Sahibi');
    mod = await signUp('Yönetici Kişi');
    guest = await signUp('Misafir');
    room = (await ok(call('POST', '/api/rooms', { title: 'Yetkili Odası' }, owner.session), 'oda')).room.id;
    name = `oda-${room}`;
    await ok(call('POST', '/api/rooms/admin', { room, user: mod.user.id }, owner.session), 'yönetici');
    await ok(call('POST', '/api/rooms/update', { id: room, rules: { joinMode: 'apply', bot: true } }, owner.session), 'kurallar');
    voice.set(name, [owner.user.id, guest.user.id]);
    await sweeps();
    assert.equal((await rowOf(room)).no_staff_since, null);
    voice.set(name, [guest.user.id]);
    await sweeps();
    assert.notEqual((await rowOf(room)).no_staff_since, null, 'sahip çıkınca sayım başlar');
    voice.set(name, [guest.user.id, mod.user.id]);
    await sweeps();
    assert.equal((await rowOf(room)).no_staff_since, null, 'yönetici gelince durur');
  });

  test('kapanma bildirisi: sayım başlayınca odadakilere bir kez, sonra girene kalan dakikayla; yetkili dönünce geri alınır', async () => {
    /** The closing notices since `from`: [who they went to, minutes]. */
    const notices = (from) =>
      lkCalls
        .slice(from)
        .filter((c) => c.method === 'SendData' && c.body.room === name)
        .map((c) => ({ to: c.body.destination_identities, ...JSON.parse(Buffer.from(c.body.data, 'base64').toString('utf8')) }))
        .filter((p) => p.type === 'closing')
        .map((p) => [p.to, p.minutes]);
    let from = lkCalls.length;
    voice.set(name, [owner.user.id, guest.user.id]);
    await sweeps();
    assert.deepEqual(notices(from), [], 'yetkili varken bildiri yok');
    voice.set(name, [guest.user.id]);
    await sweeps();
    await sweeps();
    assert.deepEqual(notices(from), [[[guest.user.id], 5]], 'son yetkili çıkınca bir kez, her taramada yeniden değil');

    // Someone who comes in while the count runs reads the minutes left then; the one already told isn't told again.
    const late = await signUp('Geç Gelen');
    from = lkCalls.length;
    await ago(room, 3);
    voice.set(name, [guest.user.id, late.user.id]);
    await sweeps();
    await sweeps();
    assert.deepEqual(notices(from), [[[late.user.id], 2]]);

    from = lkCalls.length;
    voice.set(name, [guest.user.id, late.user.id, mod.user.id]);
    await sweeps();
    await sweeps();
    assert.deepEqual(notices(from), [[[guest.user.id, late.user.id], null]], 'yönetici dönünce bir kez geri alınır');

    // The minutes are Canlı ayarlar's, not a fixed 5.
    await setLive({ room_staff_away_minutes: 10 });
    from = lkCalls.length;
    voice.set(name, [guest.user.id]);
    await sweeps();
    assert.deepEqual(notices(from), [[[guest.user.id], 10]]);
    await setLive({ room_staff_away_minutes: null });
    voice.set(name, [mod.user.id]);
    await sweeps();
    // Nobody in the room: nobody to tell.
    from = lkCalls.length;
    voice.delete(name);
    await sweeps();
    assert.deepEqual(notices(from), []);
  });

  test('bildiri gitmezse sonraki taramada yeniden denenir', async () => {
    voice.set(name, [mod.user.id]);
    await sweeps();
    const from = lkCalls.length;
    failSend = true;
    voice.set(name, [guest.user.id]);
    await sweeps();
    failSend = false;
    await sweeps();
    const sent = lkCalls.slice(from).filter((c) => c.method === 'SendData' && c.body.room === name);
    assert.ok(sent.length >= 2, 'gitmeyen yeniden denendi');
    const n = sent.length;
    await sweeps();
    assert.equal(lkCalls.slice(from).filter((c) => c.method === 'SendData' && c.body.room === name).length, n, 'gidince durur');
  });

  test('LiveKit cevap vermezse sayım baştan başlar, oda kapanmaz', async () => {
    voice.set(name, [guest.user.id]);
    await sweeps();
    // LiveKit stops answering first, and every sweep that may have asked it before then finishes, so no sweep
    // that still had a good answer sees the overdue count below.
    failPeople.add(name);
    await sweeps();
    await ago(room, 6);
    await sweeps();
    assert.deepEqual(await rowOf(room), { no_staff_since: null, paused_at: null, closed_at: null });
    failPeople.delete(name);
    failList = true;
    await sweeps();
    await new Promise((r) => setTimeout(r, 400));
    await ago(room, 6);
    await new Promise((r) => setTimeout(r, 400));
    assert.equal((await rowOf(room)).paused_at, null, 'bilinmeyen veriyle kapanmaz');
    assert.equal((await rowOf(room)).no_staff_since, null);
    failList = false;
  });

  test('süre Canlı ayarlardan: dolunca herkese haber, sesli oda biter, oda dinlenir', async () => {
    voice.set(name, [guest.user.id]);
    await sweeps();
    await setLive({ room_staff_away_minutes: 10 });
    await ago(room, 6);
    await sweeps();
    assert.equal((await rowOf(room)).paused_at, null, '10 dakika dolmadı');
    const from = lkCalls.length;
    await setLive({ room_staff_away_minutes: null });
    assert.ok(await until(async () => (await rowOf(room)).paused_at !== null), 'oda dinlenir');
    assert.ok(await until(() => lkCalls.slice(from).some((c) => c.method === 'DeleteRoom' && c.body.room === name)), 'sesli oda biter');
    const calls = lkCalls.slice(from);
    const notice = calls.findIndex((c) => c.method === 'SendData' && c.body.room === name);
    const del = calls.findIndex((c) => c.method === 'DeleteRoom' && c.body.room === name);
    assert.ok(notice >= 0 && notice < del, 'önce haber');
    assert.deepEqual(packets(from).find((p) => p.type === 'closed'), { type: 'closed', reason: 'no_staff', minutes: 5 });
    assert.equal((await rowOf(room)).closed_at, null, 'oda kapanmış sayılmaz: sahibinin odası olarak kalır');
  });

  test('dinlenen odaya yalnız yetkili girer; listeden çıkar; ayarları, yöneticisi duruyor', async () => {
    const [st, j] = await token(guest, room);
    assert.equal(st, 410);
    assert.equal(j.error, 'Oda şu an kapalı: yetkilisi gelince açılır');
    assert.equal(await listed(guest, room), false);
    assert.equal(await listed(owner, room), true, 'sahip kendi odasını görür');
    assert.equal(await listed(mod, room), false, 'yönetici genel listede görmez');
    for (const path of ['/api/rooms/managed', '/api/rooms/joined'])
      assert.ok((await ok(call('GET', path, null, mod.session), path)).rooms.some((r) => r.id === room), `yönetici Odalarım'da görür: ${path}`);
    const seen = (await ok(call('GET', `/api/room?id=${room}`, null, guest.session), 'oda')).room;
    assert.deepEqual([seen.paused, seen.closed, seen.rules.joinMode, seen.rules.bot], [true, false, 'apply', true]);
    const staff = await ok(call('GET', `/api/rooms/staff?room=${room}`, null, guest.session), 'yetkililer');
    assert.deepEqual(staff.admins.map((a) => a.id), [mod.user.id]);
    // Eski bir jetonla gelen misafir sesli odadan çıkarılır.
    const from = lkCalls.length;
    await ok(hook('participant_joined', { room: { name }, participant: { identity: guest.user.id, sid: `PA_${rnd(4)}` } }), 'katıldı');
    assert.ok(lkCalls.slice(from).some((c) => c.method === 'RemoveParticipant' && c.body.identity === guest.user.id));
    // "Oda oluştur" sahibe aynı odayı döndürür (yeni oda açılmaz).
    assert.equal((await call('POST', '/api/rooms', { title: 'Yeni' }, owner.session))[0], 409);
  });

  test('yönetici gelince oda açılır, misafir yeniden girer', async () => {
    await ok(token(mod, room), 'yönetici jetonu');
    // The room opens. The staff count itself may start again at once: the 150 ms sweep can run before the moderator
    // shows up in the voice room, which only restarts the count.
    const row = await rowOf(room);
    assert.deepEqual([row.paused_at, row.closed_at], [null, null]);
    await ok(token(guest, room), 'misafir jetonu');
    // Webhooks came (the guest's above): the list shows rooms someone is in.
    await ok(hook('participant_joined', { room: { name }, participant: { identity: mod.user.id, sid: `PA_${rnd(4)}` } }), 'yönetici katıldı');
    assert.equal(await listed(guest, room), true);
    assert.equal(await listed(mod, room), true, 'açık ve içinde biri varken yönetici de genel listede görür');
  });

  test('sesli odada görünen yetkili de açar; boş oda haber ve silme olmadan dinlenir', async () => {
    await h.sql.query('UPDATE rooms SET paused_at = now() WHERE id = $1', [room]);
    voice.set(name, [owner.user.id]);
    assert.ok(await until(async () => (await rowOf(room)).paused_at === null), 'sahip görülünce açılır');
    voice.delete(name);
    await sweeps();
    await ago(room, 6);
    const from = lkCalls.length;
    assert.ok(await until(async () => (await rowOf(room)).paused_at !== null));
    assert.equal(lkCalls.slice(from).filter((c) => (c.method === 'SendData' || c.method === 'DeleteRoom') && c.body.room === name).length, 0, 'kimse yokken haber de silme de yok');
  });

  test('ayar 0: yetkilisi olmayan oda, dolu da boş da olsa, kapanmaz; süren sayım silinir; dakikaya dönünce sayım baştan', async () => {
    voice.set(name, [owner.user.id, guest.user.id]);
    assert.ok(await until(async () => (await rowOf(room)).paused_at === null), 'sahip açar');
    voice.set(name, [guest.user.id]);
    await sweeps();
    assert.notEqual((await rowOf(room)).no_staff_since, null, 'sayım sürüyor');
    await setLive({ room_staff_away_minutes: 0 });
    assert.ok(await until(async () => (await rowOf(room)).no_staff_since === null), 'süren sayım silinir');
    const from = lkCalls.length;
    // A count left from before (as if a look of the old setting wrote it last) closes nothing either.
    await ago(room, 500);
    await sweeps();
    assert.deepEqual(await rowOf(room), { no_staff_since: null, paused_at: null, closed_at: null }, 'dolu oda açık');
    voice.delete(name);
    await sweeps();
    assert.deepEqual(await rowOf(room), { no_staff_since: null, paused_at: null, closed_at: null }, 'boş oda da açık');
    // Owners, 24 Dec 2026: while nothing closes, the list shows the empty rooms too.
    await h.sql.query('DELETE FROM room_presence WHERE room = $1', [name]);
    assert.equal(await listed(guest, room), true, 'boş oda listede');
    // An empty room comes after the ones with people, also when its last score is higher.
    const other = await signUp('Dolu Oda Sahibi');
    const full = (await ok(call('POST', '/api/rooms', { title: 'Dolu Oda' }, other.session), 'dolu oda')).room.id;
    voice.set(`oda-${full}`, [other.user.id]);
    await ok(hook('participant_joined', { room: { name: `oda-${full}` }, participant: { identity: other.user.id, sid: `PA_${rnd(4)}` } }), 'dolu odaya giriş');
    const ids = (await ok(call('GET', '/api/rooms', null, guest.session), 'liste')).rooms.map((r) => r.id);
    assert.ok(ids.indexOf(full) >= 0 && ids.indexOf(full) < ids.indexOf(room), 'dolu oda önce');
    await ok(token(guest, room), 'misafir yetkili olmadan girer');
    assert.deepEqual(packets(from).filter((p) => ['closing', 'closed'].includes(p.type)), [], 'kapanma bildirisi yok');
    // A room that rests already still waits for its staff.
    await h.sql.query('UPDATE rooms SET paused_at = now() WHERE id = $1', [room]);
    voice.set(name, [guest.user.id]);
    await sweeps();
    assert.notEqual((await rowOf(room)).paused_at, null, 'dinlenen oda kendiliğinden açılmaz');
    assert.equal(await listed(guest, room), false, 'dinlenen oda listede yok');
    voice.set(name, [owner.user.id, guest.user.id]);
    assert.ok(await until(async () => (await rowOf(room)).paused_at === null), 'sahip gelince açılır');
    voice.set(name, [guest.user.id]);
    await sweeps();
    await setLive({ room_staff_away_minutes: null });
    assert.ok(await until(async () => (await rowOf(room)).no_staff_since !== null), 'dakikaya dönünce sayım başlar');
    await sweeps();
    assert.equal((await rowOf(room)).paused_at, null, 'hemen kapanmaz, süre baştan işler');
    await h.sql.query('DELETE FROM room_presence WHERE room = $1', [name]);
    assert.equal(await listed(guest, room), false, 'dakikada boş oda yine listede yok');
  });
});

// Owners, 26 Dec 2026: a room nobody is in closes after its own time (room_empty_close_on, room_empty_minutes), also
// while a room without its staff never closes (room_staff_away_minutes 0).
describe('Boş oda', () => {
  let owner, guest, room, name;
  const entered = (who) => ok(hook('participant_joined', { room: { name }, participant: { identity: who.user.id, sid: `PA_${rnd(4)}` } }), 'katıldı');
  const left = () => h.sql.query('DELETE FROM room_presence WHERE room = $1', [name]);

  test('kapalıyken (varsayılan) boş oda sayılmaz', async () => {
    owner = await signUp('Boş Oda Sahibi');
    guest = await signUp('Boş Oda Misafiri');
    room = (await ok(call('POST', '/api/rooms', { title: 'Boşalan Oda' }, owner.session), 'oda')).room.id;
    name = `oda-${room}`;
    await setLive({ room_staff_away_minutes: 0 });
    await sweeps();
    assert.equal(await emptySince(room), null);
    await emptyAgo(room, 500);
    assert.ok(await until(async () => (await emptySince(room)) === null), 'eski sayım silinir');
    assert.equal((await rowOf(room)).paused_at, null, 'eski sayımla kapanmaz');
  });

  test('açıkken yalnız boş oda sayılır; biri (yetkili olmasa da) girince sayım silinir, çıkınca baştan başlar', async () => {
    voice.set(name, [guest.user.id]);
    await setLive({ room_empty_close_on: 1, room_empty_minutes: 10 });
    await sweeps();
    assert.equal(await emptySince(room), null, 'içinde misafir var');
    voice.delete(name);
    await sweeps();
    assert.notEqual(await emptySince(room), null, 'son kişi çıkınca sayım başlar');
    await emptyAgo(room, 9);
    await sweeps();
    assert.equal((await rowOf(room)).paused_at, null, 'süre dolmadan kapanmaz');
    voice.set(name, [guest.user.id]);
    await sweeps();
    assert.equal(await emptySince(room), null, 'biri girince silinir');
    voice.delete(name);
    await sweeps();
    assert.equal((await rowOf(room)).paused_at, null, 'sayım baştan başlar');
    assert.equal(await listed(guest, room), true, 'süre dolana kadar listede');
  });

  test('süre dolunca sessizce dinlenir, listeden çıkar; sahibi gelince açılır', async () => {
    const from = lkCalls.length;
    await emptyAgo(room, 11);
    assert.ok(await until(async () => (await rowOf(room)).paused_at !== null), 'kapanır');
    assert.equal(await emptySince(room), null);
    assert.equal((await rowOf(room)).closed_at, null, 'oda silinmez, dinlenir');
    assert.equal(lkCalls.slice(from).filter((c) => (c.method === 'SendData' || c.method === 'DeleteRoom') && c.body.room === name).length, 0, 'odada kimse yok: haber de yok');
    assert.equal(await listed(guest, room), false);
    assert.equal((await token(guest, room))[0], 410);
    await ok(token(owner, room), 'sahibi girer');
    voice.set(name, [owner.user.id]);
    assert.ok(await until(async () => (await rowOf(room)).paused_at === null), 'sahibiyle açılır');
    await sweeps();
    assert.equal((await rowOf(room)).paused_at, null, 'eski sayımla geri kapanmaz');
  });

  test('sayım dolarken yeni giren kişi varsa kapanmaz (LiveKit onu daha göstermiyorsa)', async () => {
    voice.delete(name);
    await sweeps();
    await entered(guest);
    await emptyAgo(room, 11);
    await sweeps();
    assert.equal((await rowOf(room)).paused_at, null, 'az önce giren var');
    await left();
    assert.ok(await until(async () => (await rowOf(room)).paused_at !== null), 'çıkınca kapanır');
  });

  test('kendi süresine uyar: yetkilisi olmayan oda süresi boş odaya işlemez, dolu odaya işler', async () => {
    voice.set(name, [owner.user.id]);
    assert.ok(await until(async () => (await rowOf(room)).paused_at === null));
    await setLive({ room_staff_away_minutes: 5, room_empty_minutes: 30 });
    voice.set(name, [guest.user.id]);
    await sweeps();
    assert.notEqual((await rowOf(room)).no_staff_since, null, 'yetkilisi yok, içinde misafir var');
    voice.delete(name);
    await sweeps();
    assert.equal((await rowOf(room)).no_staff_since, null, 'boşalınca öteki kuralın sayımı durur');
    await ago(room, 20);
    await sweeps();
    assert.equal((await rowOf(room)).paused_at, null, 'boş oda 30 dakikayı bekler');
    voice.set(name, [guest.user.id]);
    await sweeps();
    await ago(room, 6);
    assert.ok(await until(async () => (await rowOf(room)).paused_at !== null), 'dolu ama yetkilisiz oda 5 dakikada kapanır');
    assert.ok(await until(() => !voice.has(name)), 'sesli oda biter');
  });

  test('LiveKit cevap vermezse sayım baştan başlar; odadakiler okunamazsa oda boş sayılmaz', async () => {
    voice.set(name, [owner.user.id]);
    assert.ok(await until(async () => (await rowOf(room)).paused_at === null));
    voice.delete(name);
    await sweeps();
    failList = true;
    try {
      // A sweep that read its list before the failure still counts this room as empty: let it end first.
      await sweeps();
      await emptyAgo(room, 500);
      assert.ok(await until(async () => (await emptySince(room)) === null), 'bilinmeyince silinir');
      assert.equal((await rowOf(room)).paused_at, null);
    } finally {
      failList = false;
    }
    voice.set(name, [guest.user.id]);
    failPeople.add(name);
    try {
      await sweeps();
      await emptyAgo(room, 500);
      await sweeps();
      assert.equal((await rowOf(room)).paused_at, null, 'okunamayan oda kapanmaz');
      assert.equal(await emptySince(room), null);
    } finally {
      failPeople.delete(name);
    }
  });

  test('ayar kapatılınca süren sayım silinir', async () => {
    await setLive({ room_staff_away_minutes: 0 });
    voice.delete(name);
    await sweeps();
    assert.notEqual(await emptySince(room), null);
    await setLive({ room_empty_close_on: 0 });
    assert.ok(await until(async () => (await emptySince(room)) === null));
    await setLive({ room_staff_away_minutes: null, room_empty_close_on: null, room_empty_minutes: null });
  });
});
