// Dans Pisti (dance.mjs, dance-rules.mjs) against a real Postgres and a fake LiveKit: off until staff open it; the owner,
// an admin or a DJ opens a room's floor with a ready-made song, which goes round by itself; paid gifts sent while it plays
// raise the level (once each, bag gifts and replays never), a quiet time lowers it, other music closes it and the level
// waits; phones get it in the room's metadata and in the gift's packet; an older app's answers keep their shape; staff add,
// change, switch off and remove songs, on record.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

import { DANCE_AMOUNTS, DANCE_LEVELS, LOOP_BEATS, LOOP_BPM, danceLevel, danceRules, danceView, settleDance } from '../dance-rules.mjs';
import { PANEL_ROUTES } from '../panel.mjs';
import { rnd, startApi } from './harness.mjs';

const lkCalls = [];
const LK_PORT = 31000 + (process.pid % 900);
const lk = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    lkCalls.push({ method: req.url.split('/').pop(), body: JSON.parse(body || '{}') });
    res.writeHead(200, { 'content-type': 'application/json' }).end('{}');
  });
});
await new Promise((r) => lk.listen(LK_PORT, '127.0.0.1', r));
after(() => new Promise((r) => (lk.closeAllConnections?.(), lk.close(r))));

const CDN = 'https://cdn.test';
const h = startApi({
  LIVEKIT_API_URL: `http://127.0.0.1:${LK_PORT}`,
  S3_ENDPOINT: 'https://acc.r2.cloudflarestorage.com',
  S3_BUCKET: 'media',
  S3_KEY: 'k',
  S3_SECRET: 's',
  S3_PUBLIC_URL: CDN,
  PUBLIC_URL: 'self',
  DANCE_SWEEP_MS: '100',
});
const { call, signUp } = h;
const ok = async (p, what = 'istek') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const refused = async (p, code, re) => {
  const [st, j] = await p;
  assert.equal(st, code, `beklenen ${code}, gelen ${st}: ${j.error}`);
  if (re) assert.match(j.error, re);
  return j;
};
const until = async (fn, ms = 6000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return false;
};
const metas = (room) => lkCalls.filter((x) => x.method === 'UpdateRoomMetadata' && x.body.room === `oda-${room}`).map((x) => JSON.parse(x.body.metadata));
const lastMeta = (room) => metas(room).pop();
const giftPackets = (room) =>
  lkCalls
    .filter((c) => c.method === 'SendData' && c.body.room === `oda-${room}`)
    .map((c) => JSON.parse(Buffer.from(c.body.data, 'base64').toString('utf8')))
    .filter((p) => p.type === 'gift');

let admin;
const asAdmin = async () => (admin ??= await h.account('Pist Yöneticisi', 'admin'));
const songBody = (title, extra = {}) => ({ title, url: `${CDN}/dancemusic/${admin.user.id}/${rnd(4)}.mp3`, seconds: 96, size: 1_500_000, bpm: 120, beatMs: 0, enabled: true, ...extra });
const addSong = async (title, extra) => {
  await asAdmin();
  return (await ok(call('POST', '/api/admin/dance/track', songBody(title, extra), admin.session), title)).track;
};
const newRoom = async (owner) => (await ok(call('POST', '/api/rooms', { title: `Pist ${rnd(2)}` }, owner.session), 'oda')).room.id;
const music = (room, who, body) => call('POST', '/api/rooms/music', { room, ...body }, who.session);
const send = (from, to, room, giftId, ref = rnd(6)) => call('POST', '/api/gifts/send', { to: to.user.id, giftId, count: 1, room, ref }, from.session);
/** A gift sent, and the room told of it (the packet goes out after the answer). */
const gave = async (from, to, room, giftId, ref) => {
  const n = giftPackets(room).length;
  const r = await send(from, to, room, giftId, ref);
  if (r[0] === 200 && !r[1].replay) assert.ok(await until(() => giftPackets(room).length > n), 'hediye paketi');
  return r;
};
const floorsOn = async (on) => {
  if ((await ok(call('GET', '/api/dance', null, (await asAdmin()).session))).on !== (on === 1)) await h.setLive({ dance_on: on });
};
const rowOf = async (room) => (await h.sql.query('SELECT coins::int AS coins, last_at FROM room_dance WHERE room_id = $1', [room])).rows[0];
/** The floor had no gift for this long. */
const quiet = (room, minutes) => h.sql.query("UPDATE room_dance SET last_at = last_at - make_interval(mins => $2) WHERE room_id = $1", [room, minutes]);
/** LiveKit tells the server that the voice room opened with nobody in it (a signed webhook). */
const roomStarted = async (room) => {
  const body = JSON.stringify({ event: 'room_started', id: `EV_${rnd(4)}`, createdAt: String(Math.floor(Date.now() / 1000)), room: { name: `oda-${room}` } });
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const claims = { iss: 'testkey', exp: Math.floor(Date.now() / 1000) + 60, sha256: crypto.createHash('sha256').update(body).digest('base64') };
  const hp = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(claims)}`;
  const sig = crypto.createHmac('sha256', 'testsecret').update(hp).digest('base64url');
  await ok(call('POST', '/api/livekit/webhook', body, null, { authorization: `${hp}.${sig}`, 'content-type': 'application/webhook+json' }), 'webhook');
};
const at = [0, 2_000, 10_000, 40_000, 100_000];

describe('Dans Pisti: kurallar', () => {
  test('seviye, düşme ve ayarlar', () => {
    const fields = Object.fromEntries(Object.values(DANCE_AMOUNTS).map((x) => [x.field, x.default]));
    const rules = danceRules(fields);
    assert.deepEqual(rules, { on: false, at, dropMs: 600_000 });
    assert.equal(danceRules({ ...fields, danceOn: 1 }).on, true);
    // A goal below the one before it opens with it.
    assert.deepEqual(danceRules({ ...fields, danceL3: 500 }).at, [0, 2_000, 2_000, 40_000, 100_000]);
    assert.deepEqual([0, 1_999, 2_000, 9_999, 10_000, 40_000, 99_999, 100_000, 9e9].map((c) => danceLevel(at, c)), [1, 1, 2, 2, 3, 4, 4, 5, 5]);
    assert.equal(at.length, DANCE_LEVELS);
    assert.equal((LOOP_BEATS * 60) / LOOP_BPM, 8, 'döngü 8 saniye');

    const go = (coins, minutes) => settleDance({ coins, last: 0 }, minutes * 60_000, rules);
    assert.deepEqual(go(45_000, 9), { coins: 45_000, last: 0 }, 'süre dolmadan düşmez');
    assert.deepEqual(go(45_000, 10), { coins: 10_000, last: 600_000 }, 'bir seviye iner');
    assert.deepEqual(go(250_000, 25), { coins: 10_000, last: 1_200_000 }, 'iki seviye');
    assert.deepEqual(go(250_000, 600), { coins: 0, last: 2_400_000 }, 'en alta iner, orada kalır');
    assert.deepEqual(go(900, 10), { coins: 0, last: 600_000 }, 'birinci seviyede biriken de silinir');
    assert.deepEqual(danceView({ coins: 2_500, last: 1 }, rules), { level: 2, coins: 2_500, from: 2_000, next: 10_000, dropsAt: 600_001 });
    assert.deepEqual(danceView({ coins: 0, last: 1 }, rules), { level: 1, coins: 0, from: 0, next: 2_000, dropsAt: null });
    assert.equal(danceView({ coins: 100_000, last: 1 }, rules).next, null);
    // Every level at the same coins: falls all the way at once, never round and round.
    assert.deepEqual(settleDance({ coins: 500, last: 0 }, 600_000, { at: [0, 100, 100, 100, 100], dropMs: 600_000 }), { coins: 0, last: 600_000 });
  });

  test('uygulamayla gelen parçalar: dosyası var, döngüyle tam bölünür', async () => {
    const { READY } = await import('../dance.mjs').catch(() => ({ READY: null }));
    // The module needs the server's settings to load; the list is read from its source when it can't.
    const src = fs.readFileSync(path.join(import.meta.dirname, '..', 'dance.mjs'), 'utf8');
    const list = READY ?? [...src.matchAll(/slug: '([a-z-]+)', title: '[^']+', seconds: (\d+), bpm: (\d+)/g)].map((m) => ({ slug: m[1], seconds: Number(m[2]), bpm: Number(m[3]) }));
    assert.equal(list.length, 6);
    for (const t of list) {
      assert.ok(fs.existsSync(path.join(import.meta.dirname, '..', 'fx', 'pist', `${t.slug}.mp3`)), t.slug);
      const loops = (t.seconds * t.bpm) / 60 / LOOP_BEATS;
      assert.ok(Math.abs(loops - Math.round(loops)) < 1e-9, `${t.slug}: ${loops} döngü`);
    }
  });
});

describe('Dans Pisti: oda', () => {
  test('kapalıyken yok; açılınca sahibi, yönetici ve DJ açar; parça kendi kendine döner; eski uygulamanın gördüğü aynı', async () => {
    const owner = await signUp('Pist Sahibi');
    const boss = await signUp('Pist Yardımcı');
    const dj = await signUp('Pist DJ');
    const guest = await signUp('Pist Misafir');
    const room = await newRoom(owner);
    await ok(call('POST', '/api/rooms/admin', { room, user: boss.user.id }, owner.session), 'yönetici');
    await ok(call('POST', '/api/rooms/dj', { room, user: dj.user.id, dj: true }, owner.session), 'dj');
    const a = await addSong('Deneme Bir');
    const b = await addSong('Deneme İki', { bpm: 105.5, beatMs: 40, seconds: 64 });

    // Off everywhere.
    assert.deepEqual((await ok(call('GET', '/api/dance', null, owner.session))).tracks, []);
    await refused(music(room, owner, { action: 'dance', track: a.id }), 403, /kapalı/);
    await floorsOn(1);
    const list = await ok(call('GET', '/api/dance', null, guest.session));
    assert.equal(list.on, true);
    assert.deepEqual(list.levels.map((x) => x.coins), at);
    assert.equal(list.dropMinutes, 10);
    const own = list.tracks.filter((t) => t.url.includes('/api/fx/d/'));
    assert.equal(own.length, 6, 'uygulamayla gelen 6 parça');
    assert.ok(own.every((t) => t.url.startsWith(`${h.base}/api/fx/d/`) && t.bpm >= 90), 'tam adres ve tempo');

    await refused(music(room, guest, { action: 'dance', track: a.id }), 403);
    await refused(music(room, owner, { action: 'dance', track: '999999999' }), 404);
    await refused(music(room, owner, { action: 'dance', track: 'x' }), 400);
    // A song of someone's library opens no floor.
    const mine = (await ok(call('POST', '/api/music', { title: 'Kendi', url: `${CDN}/music/${owner.user.id}/k.mp3`, seconds: 60, size: 1000 }, owner.session))).track;
    await refused(music(room, owner, { action: 'dance', track: mine.id }), 404);
    // And a ready-made one isn't in anyone's library.
    await refused(music(room, owner, { action: 'play', track: a.id }), 404);
    assert.deepEqual((await ok(call('GET', '/api/music', null, owner.session))).tracks.map((t) => t.id), [mine.id]);

    // Each starts it over the one before: a higher rank over a lower one (music.mjs MUSIC_RANK).
    for (const who of [dj, boss, owner]) {
      const m = (await ok(music(room, who, { action: 'dance', track: a.id }), who.user.name)).music;
      assert.deepEqual([m.tracks.length, m.tracks[0].title, m.tracks[0].bpm, m.tracks[0].beatMs, m.order.length], [1, 'Deneme Bir', 120, 0, 1], 'listede tek hazır parça');
      assert.equal(m.repeat, 'one', 'eski uygulama da başa sarar');
      assert.equal(m.tracks[0].url, a.url);
    }
    assert.equal((await music(room, dj, { action: 'dance', track: a.id }))[0], 403, 'DJ sahibin başlattığı pistin şarkısını değiştiremez');
    const meta = lastMeta(room);
    assert.deepEqual({ ...meta.dance, clip: 0, scene: 0 }, { level: 1, coins: 0, from: 0, next: 2_000, dropsAt: null, clip: 0, scene: 0 });
    assert.deepEqual(Object.keys(meta).sort(), ['dance', 'layoutId', 'lockedSeats', 'micCount', 'micQueue', 'music', 'queue', 'seatColor', 'video'], 'yalnız yeni alan eklendi');

    // Hours later the same song plays (the room's own repeat is off).
    await h.sql.query("UPDATE rooms SET music_started_at = now() - interval '1 hour' WHERE id = $1", [room]);
    let m = (await ok(call('GET', `/api/rooms/music?room=${room}`, null, guest.session))).music;
    assert.equal(m.tracks[0].title, 'Deneme Bir');
    assert.ok(Date.now() - m.startedAt < 96_000);
    assert.equal((await h.sql.query('SELECT music_repeat FROM rooms WHERE id = $1', [room])).rows[0].music_repeat ?? 'off', 'off');

    // Another ready-made one takes its place; a song of the room's own closes the floor.
    m = (await ok(music(room, owner, { action: 'dance', track: b.id }))).music;
    assert.deepEqual([m.tracks[0].title, m.tracks[0].bpm, m.tracks[0].beatMs, m.order.length], ['Deneme İki', 105.5, 40, 1]);
    m = (await ok(music(room, owner, { action: 'play', track: mine.id }))).music;
    assert.deepEqual([m.tracks[0].title, m.tracks[0].bpm, m.repeat], ['Kendi', undefined, 'off']);
    assert.equal(lastMeta(room).dance, undefined, 'başka müzikte pist yok');
    await ok(music(room, owner, { action: 'dance', track: a.id }));
    assert.equal(lastMeta(room).dance.level, 1);
    await ok(music(room, owner, { action: 'stop' }));
    assert.equal(lastMeta(room).dance, undefined, 'müzik durunca pist yok');

    // YouTube on the shared screen hides it, and it isn't opened over one.
    await ok(music(room, owner, { action: 'dance', track: a.id }));
    await ok(call('POST', '/api/rooms/video', { room, video: { videoId: 'dQw4w9WgXcQ', status: 'playing', position: 0 } }, owner.session));
    assert.equal(lastMeta(room).dance, undefined);
    await refused(music(room, owner, { action: 'dance', track: b.id }), 409, /YouTube/);
    await ok(call('POST', '/api/rooms/video', { room, video: null }, owner.session));
    assert.equal(lastMeta(room).dance.level, 1);

    // The switch closes it everywhere at once; the music plays on.
    await floorsOn(0);
    assert.ok(await until(() => lastMeta(room).dance === undefined), 'kapatınca odaya hemen yazılır');
    assert.equal(lastMeta(room).music.tracks[0].title, 'Deneme Bir');
    assert.deepEqual((await ok(call('GET', '/api/catalog'))).fx.filter((x) => x.kind === 'dance'), []);
    await floorsOn(1);
    assert.ok(await until(() => lastMeta(room).dance?.level === 1), 'açınca geri gelir');
  });

  test('liste dolu ve sırada başka parçalar varken de açılır', async () => {
    const owner = await signUp('Dolu Liste');
    const room = await newRoom(owner);
    const a = await addSong('Araya Giren');
    const mine = (await ok(call('POST', '/api/music', { title: 'Uzun', url: `${CDN}/music/${owner.user.id}/u.mp3`, seconds: 600, size: 1000 }, owner.session))).track;
    await h.sql.query('INSERT INTO room_music_queue (room_id, track_id, added_by, pos) SELECT $1, $2, $3, g FROM generate_series(1, 50) g', [room, mine.id, owner.user.id]);
    await ok(music(room, owner, { action: 'resume' }));
    // Nothing played yet: no row may leave for it.
    await refused(music(room, owner, { action: 'dance', track: a.id }), 409, /en fazla 50/);
    await ok(music(room, owner, { action: 'skip' }));
    const m = (await ok(music(room, owner, { action: 'dance', track: a.id }))).music;
    assert.equal(m.order.length, 50);
    assert.equal(m.tracks[0].title, 'Araya Giren');
    const i = m.order.indexOf(m.tracks[0].key);
    assert.equal(i, 1, 'çalan parçanın hemen ardında');
    // Round again with another one: it takes the first one's place.
    const b = await addSong('Yerine Geçen');
    const n = (await ok(music(room, owner, { action: 'dance', track: b.id }))).music;
    assert.deepEqual([n.order.length, n.order.indexOf(n.tracks[0].key)], [50, 1]);
    // Skipped: the list goes on, and the floor closes.
    assert.equal((await ok(music(room, owner, { action: 'skip' }))).music.tracks[0].title, 'Uzun');
    assert.equal(lastMeta(room).dance, undefined);
  });

  test('hediye: yalnız pist açıkken ve jetonla gelen; bir kez sayılır; seviye pakette ve odada; sessiz kalınca iner', async () => {
    const owner = await signUp('Hediye Pisti');
    const giver = await signUp('Cömert');
    const room = await newRoom(owner);
    const a = await addSong('Hediye Şarkısı');
    await h.credit(giver.user.id, 300_000);

    // No floor: nothing counts, the packet is as before.
    await ok(gave(giver, owner, room, 'g6'));
    assert.equal(await rowOf(room), undefined);
    assert.equal(giftPackets(room).pop().dance, undefined);

    await ok(music(room, owner, { action: 'dance', track: a.id }));
    const ref = rnd(6);
    await ok(gave(giver, owner, room, 'g6', ref)); // 1.999
    assert.equal((await rowOf(room)).coins, 1_999);
    let p = giftPackets(room).pop();
    assert.deepEqual([p.dance.level, p.dance.coins, p.dance.next, p.dance.up], [1, 1_999, 2_000, false]);
    // The same send again: the gift's replay, not counted twice.
    await ok(gave(giver, owner, room, 'g6', ref));
    assert.equal((await rowOf(room)).coins, 1_999);

    const before = metas(room).length;
    await ok(gave(giver, owner, room, 'g1')); // 10
    p = giftPackets(room).pop();
    assert.deepEqual([p.from, p.dance.level, p.dance.coins, p.dance.from, p.dance.next, p.dance.up], [giver.user.id, 2, 2_009, 2_000, 10_000, true]);
    assert.ok(p.dance.dropsAt > Date.now() + 590_000 && p.dance.dropsAt < Date.now() + 601_000);
    assert.ok(await until(() => lastMeta(room).dance.level === 2 && metas(room).length > before), 'yeni seviye odanın bilgisinde');

    // A bag gift cost nothing: it shows, and counts nothing.
    await h.sql.query("INSERT INTO backpack_moves (user_id, gift_id, delta, source, ref) VALUES ($1, 'g2', 1, 'call_task', $2)", [giver.user.id, rnd(6)]);
    await h.sql.query("INSERT INTO backpack_items (user_id, gift_id, count) VALUES ($1, 'g2', 1)", [giver.user.id]);
    await ok(call('POST', '/api/backpack/send', { to: owner.user.id, giftId: 'g2', count: 1, room, ref: rnd(6) }, giver.session), 'çanta');
    assert.equal((await rowOf(room)).coins, 2_009);
    assert.equal(giftPackets(room).pop().dance, undefined);

    // Two levels at once.
    await ok(gave(giver, owner, room, 'h20')); // 24.999
    await ok(gave(giver, owner, room, 'h20'));
    p = giftPackets(room).pop();
    assert.deepEqual([p.dance.level, p.dance.coins], [4, 2_009 + 2 * 24_999]);

    // Paused: the dancers stand, gifts don't count.
    await ok(music(room, owner, { action: 'pause' }));
    await ok(gave(giver, owner, room, 'g1'));
    assert.equal((await rowOf(room)).coins, 2_009 + 2 * 24_999);
    await ok(music(room, owner, { action: 'resume' }));

    // Ten quiet minutes: one level down, to that level's start; the next gift adds to that.
    await quiet(room, 11);
    await ok(music(room, owner, { action: 'pause' }));
    await ok(music(room, owner, { action: 'resume' }));
    assert.deepEqual([lastMeta(room).dance.level, lastMeta(room).dance.coins], [3, 10_000]);
    await ok(gave(giver, owner, room, 'g1'));
    assert.equal((await rowOf(room)).coins, 10_010);

    // Closed and opened again: the level waited (and fell as time passed).
    await ok(music(room, owner, { action: 'stop' }));
    await ok(gave(giver, owner, room, 'g6'));
    assert.equal((await rowOf(room)).coins, 10_010, 'pist kapalıyken sayılmaz');
    await ok(music(room, owner, { action: 'dance', track: a.id }));
    assert.equal(lastMeta(room).dance.coins, 10_010);
    await quiet(room, 300);
    await ok(music(room, owner, { action: 'dance', track: a.id }));
    assert.deepEqual([lastMeta(room).dance.level, lastMeta(room).dance.coins, lastMeta(room).dance.dropsAt], [1, 0, null]);

    // Off everywhere: nothing counts.
    await floorsOn(0);
    await ok(gave(giver, owner, room, 'g1'));
    assert.equal(giftPackets(room).pop().dance, undefined);
    await floorsOn(1);
  });

  test('aynı anda gelen hediyelerin hepsi sayılır; düşme zamanı gelince oda kendiliğinden duyar; boş oda baştan başlar', async () => {
    const owner = await signUp('Kalabalık Pist');
    const room = await newRoom(owner);
    const a = await addSong('Kalabalık');
    await ok(music(room, owner, { action: 'dance', track: a.id }));
    const people = await Promise.all(Array.from({ length: 12 }, (_, i) => signUp(`Dansçı ${i}`)));
    for (const p of people) await h.credit(p.user.id, 2_000);
    const r = await Promise.all(people.flatMap((p) => Array.from({ length: 3 }, () => send(p, owner, room, 'g5')))); // 500 each
    assert.ok(r.every(([st]) => st === 200), r.map(([st, j]) => `${st} ${j.error ?? ''}`).join());
    assert.equal((await rowOf(room)).coins, 36 * 500);
    // A gift's answer doesn't wait for its packet: all of them first.
    assert.ok(await until(() => giftPackets(room).length >= 36), 'hediye paketleri');
    assert.deepEqual(giftPackets(room).filter((p) => p.dance?.up).map((p) => p.dance.level).sort(), [2, 3], 'her seviye bir kez duyurulur');

    // Its time is up in a moment: the room is told without anyone doing anything.
    await h.setLive({ dance_drop_minutes: 1 });
    await h.sql.query("UPDATE room_dance SET last_at = now() - interval '59 seconds' WHERE room_id = $1", [room]);
    await ok(music(room, owner, { action: 'pause' }));
    await ok(music(room, owner, { action: 'resume' }));
    assert.equal(lastMeta(room).dance.level, 3);
    assert.ok(await until(() => lastMeta(room).dance.level === 2, 5_000), 'süre dolunca iner');
    await h.setLive({ dance_drop_minutes: 10 });

    // Everyone left and someone came back: no music, no floor, and the next floor starts from nothing.
    await roomStarted(room);
    assert.equal(await rowOf(room), undefined);
    assert.equal(lastMeta(room).dance, undefined);
    await ok(music(room, owner, { action: 'dance', track: a.id }));
    assert.deepEqual([lastMeta(room).dance.level, lastMeta(room).dance.coins], [1, 0]);
  });
});

describe('Dans Pisti: yönetim', () => {
  test('yalnız yönetici; parça ekler, değiştirir, kapatır, siler; kayda geçer; dosya adresi ve değerler denetlenir', async () => {
    await asAdmin();
    const user = await signUp('Sıradan');
    for (const [m, p] of [['GET', '/api/admin/dance'], ['POST', '/api/admin/dance/track'], ['POST', '/api/admin/dance/track/remove']]) {
      assert.ok(PANEL_ROUTES.has(`${m} ${p}`), p);
      await refused(call(m, p, m === 'POST' ? {} : null, user.session), 403);
    }
    await refused(call('POST', '/api/media/upload-url', { kind: 'dancemusic', contentType: 'audio/mpeg', size: 1000 }, user.session), 403);
    const up = await ok(call('POST', '/api/media/upload-url', { kind: 'dancemusic', contentType: 'audio/mpeg', size: 1000 }, admin.session));
    assert.ok(up.publicUrl.includes('/dancemusic/'));

    const bad = (extra, re) => refused(call('POST', '/api/admin/dance/track', songBody('Hatalı', extra), admin.session), 400, re);
    await bad({ title: '' }, /Parça adı/);
    await bad({ url: 'https://baska.site/a.mp3' }, /dosya/);
    await bad({ url: `${CDN}/music/${admin.user.id}/a.mp3` }, /dosya/);
    await bad({ bpm: 80 }, /Tempo/);
    await bad({ bpm: 200 }, /Tempo/);
    await bad({ bpm: '120' }, /Tempo/);
    await bad({ seconds: 5 }, /20 saniye/);
    await bad({ beatMs: -1 }, /İlk vuruş/);
    await bad({ beatMs: 10_001 }, /İlk vuruş/); // a phone takes more than 10 s as 0
    await bad({ enabled: 'evet' });

    const t = await addSong('Yeni Parça', { bpm: 128.5 });
    assert.deepEqual([t.title, t.bpm, t.enabled, t.own], ['Yeni Parça', 128.5, true, false]);
    const view = await ok(call('GET', '/api/admin/dance', null, admin.session));
    assert.ok(view.tracks.some((x) => x.id === t.id) && view.limits.bpmMin === 90);

    // It plays in a room; switched off it stops there and can't be picked.
    const owner = await signUp('Parça Odası');
    const room = await newRoom(owner);
    await floorsOn(1);
    await ok(music(room, owner, { action: 'dance', track: t.id }));
    assert.equal((await ok(call('GET', '/api/admin/dance', null, admin.session))).floors >= 1, true);
    const off = (await ok(call('POST', '/api/admin/dance/track', { ...songBody('Yeni Ad', { bpm: 128.5 }), id: t.id, enabled: false }, admin.session))).track;
    assert.deepEqual([off.title, off.enabled], ['Yeni Ad', false]);
    assert.deepEqual([lastMeta(room).dance, lastMeta(room).music.tracks], [undefined, []]);
    await refused(music(room, owner, { action: 'dance', track: t.id }), 404);
    assert.ok(!(await ok(call('GET', '/api/dance', null, owner.session))).tracks.some((x) => x.id === t.id));

    // A song that came with the server: its name and switch only; it can't be removed.
    const own = view.tracks.find((x) => x.own);
    const changed = (await ok(call('POST', '/api/admin/dance/track', { id: own.id, title: 'Başka Ad', artist: 'Ekip', enabled: true, bpm: 99, url: 'x' }, admin.session))).track;
    assert.deepEqual([changed.title, changed.artist, changed.bpm, changed.url], ['Başka Ad', 'Ekip', own.bpm, own.url]);
    await refused(call('POST', '/api/admin/dance/track/remove', { id: own.id }, admin.session), 409);
    await ok(call('POST', '/api/admin/dance/track/remove', { id: t.id }, admin.session));
    await refused(call('POST', '/api/admin/dance/track/remove', { id: t.id }, admin.session), 404);

    const log = (await h.sql.query("SELECT action, detail FROM audit_events WHERE actor = $1 AND action LIKE 'dance.%' ORDER BY id", [admin.user.id])).rows.filter((x) => x.detail.track === t.id);
    assert.deepEqual(log.map((x) => x.action), ['dance.track', 'dance.track', 'dance.track.remove']);
    assert.deepEqual([log[0].detail.before, log[1].detail.before.title, log[1].detail.after.title, log[1].detail.after.enabled], [null, 'Yeni Parça', 'Yeni Ad', false]);
  });

  test('kapatılan parça aynı anda açılan odada da kalmaz; kimse kilitlenmez', async () => {
    await floorsOn(1);
    const owners = await Promise.all(Array.from({ length: 6 }, (_, i) => signUp(`Yarış ${i}`)));
    const rooms = await Promise.all(owners.map((o) => newRoom(o)));
    for (let round = 0; round < 4; round++) {
      const t = await addSong(`Yarış Parçası ${round}`);
      const switchOff = () => call('POST', '/api/admin/dance/track', { ...songBody('Yarış'), url: t.url, id: t.id, enabled: false }, admin.session);
      const answers = await Promise.all([...rooms.slice(0, 3).map((r, i) => music(r, owners[i], { action: 'dance', track: t.id })), switchOff(), ...rooms.slice(3).map((r, i) => music(r, owners[i + 3], { action: 'dance', track: t.id }))]);
      for (const [st, j] of answers) assert.ok(st === 200 || (st === 404 && /artık yok/.test(j.error)), `${st} ${j.error}`);
      assert.equal(answers[3][0], 200);
      assert.equal((await h.sql.query('SELECT count(*)::int AS n FROM room_music_queue WHERE track_id = $1', [t.id])).rows[0].n, 0, 'kapalı parça hiçbir odada çalmaz');
    }
  });

  // CI, 23 Dec 2026: the ranking (room-rank.mjs) wrote its new rooms in the order the table gave them while a song was
  // switched off in the same rooms in id order (music.mjs dropFromQueues): each held a room the other waited for, and
  // one of the two got a 500.
  test('oda sıralaması yeni odaları yazarken kapatılan parça: iki taraf da biter, kimse kilitlenmez', async () => {
    await floorsOn(1);
    const t = await addSong('Sıra Parçası');
    // Two rooms whose own ids are in the opposite order to their owners' and to their opening: `low` is the one the
    // switch-off locks first, and a count that doesn't go in id order takes the other one before it.
    const opened = [];
    let pair = null;
    while (!pair) {
      const owner = await signUp(`Sıra ${opened.length}`);
      const last = { owner, room: await newRoom(owner) };
      const before = opened.find((x) => x.room > last.room && x.owner.user.id < owner.user.id);
      if (before) pair = [before, last];
      opened.push(last);
    }
    for (const x of pair) await ok(music(x.room, x.owner, { action: 'dance', track: t.id }), 'pist');
    const rooms = pair.map((x) => x.room);
    const low = rooms[1];
    const waiting = (re) => until(async () => (await h.sql.query("SELECT query FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'")).rows.some((x) => re.test(x.query)));
    const hold = await h.sql.connect();
    let off;
    let count;
    try {
      await hold.query('BEGIN');
      await hold.query('SELECT 1 FROM rooms WHERE id = $1 FOR UPDATE', [low]);
      // New to the ranking: a room's first row there also holds the room itself (the foreign key). Deleted with the room
      // held, or the ranking's own count (every minute) writes the rows again in between and the one below never waits.
      await h.sql.query('DELETE FROM room_rank WHERE room_id = ANY($1::uuid[])', [rooms]);
      off = call('POST', '/api/admin/dance/track', { ...songBody('Sıra'), url: t.url, id: t.id, enabled: false }, admin.session);
      assert.ok(await waiting(/music_current.* FROM rooms .*FOR UPDATE/), 'parçayı kapatan ilk odada sırada');
      count = call('POST', '/api/admin/room-rank/recompute', null, admin.session);
      assert.ok(await waiting(/INSERT INTO room_rank/), 'sıralama aynı odada bekliyor');
    } finally {
      await hold.query('COMMIT');
      hold.release();
    }
    await ok(off, 'parça kapandı');
    await ok(count, 'sıralama sayıldı');
    assert.equal((await h.sql.query('SELECT count(*)::int AS n FROM room_music_queue WHERE track_id = $1', [t.id])).rows[0].n, 0, 'kapalı parça hiçbir odada çalmaz');
    assert.equal((await h.sql.query('SELECT count(*)::int AS n FROM room_rank WHERE room_id = ANY($1::uuid[])', [rooms])).rows[0].n, rooms.length, 'her odanın puanı yazıldı');
  });

  test('dosyalar: parça ve sahne bu sunucudan, kısmi istek, olmayan 404', async () => {
    await floorsOn(1);
    const { tracks } = await ok(call('GET', '/api/dance', null, (await signUp('Dosya')).session));
    const own = tracks.find((t) => t.url.includes('/api/fx/d/'));
    const part = await fetch(own.url, { headers: { range: 'bytes=0-99' } });
    assert.deepEqual([part.status, part.headers.get('content-type'), (await part.arrayBuffer()).byteLength], [206, 'audio/mpeg', 100]);
    for (const bad of ['yok.mp3', '..%2Froket.mp4', 'SEVIYE-1.mp4', 'a.txt']) assert.equal((await fetch(`${h.base}/api/fx/d/${bad}`)).status, 404, bad);
    // The dances in the catalog are stored clips under /d/ (an older app's filter knows no such address).
    for (const x of (await ok(call('GET', '/api/catalog'))).fx.filter((f) => f.kind === 'dance')) {
      assert.match(x.url, /^\/api\/fx\/d\/seviye-[1-5]\.mp4\?v=[0-9a-f]{12}$/);
      assert.ok(x.bytes > 0 && Math.abs(x.ms - 8000) < 60, `${x.id}: ${x.ms} ms`);
    }
  });
});
