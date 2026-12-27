// Telefondaki şarkının geçici kopyası (music.mjs, POST /api/music/passing), against a real Postgres, a stand-in for the
// bucket and a fake LiveKit: a song of the phone's own list has its file in the storage only around its turn in a room.
// It is in nobody's library and doesn't use up the older apps' 50; what plays and what comes next stays; what has played,
// was taken off or never arrived leaves, file and row; library tracks of older apps are never touched.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';

import { rnd, startApi } from './harness.mjs';

const CDN = 'https://cdn.example.com';
const stored = new Map();
const keyIn = (url) => decodeURIComponent(new URL(url, 'http://x').pathname.replace(/^\/media\//, ''));
const S3_PORT = 21000 + (process.pid % 900);
const bucket = http.createServer((req, res) => {
  const key = keyIn(req.url);
  if (req.method === 'DELETE') return stored.delete(key), res.writeHead(204).end();
  if (req.method === 'PUT') {
    req.resume();
    stored.set(key, { size: Number(req.headers['content-length'] ?? 0), type: req.headers['content-type'] ?? '' });
    return res.writeHead(200).end();
  }
  const f = req.method === 'HEAD' && stored.get(key);
  return f ? res.writeHead(200, { 'content-length': String(f.size), 'content-type': f.type }).end() : res.writeHead(404).end();
});
bucket.listen(S3_PORT, '127.0.0.1');
after(() => bucket.close());

const metas = [];
const LK_PORT = 22900 + (process.pid % 900);
const lk = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    if (req.url.endsWith('UpdateRoomMetadata')) metas.push(JSON.parse(body));
    res.writeHead(200, { 'content-type': 'application/json' }).end('{}');
  });
});
lk.listen(LK_PORT, '127.0.0.1');
after(() => (lk.closeAllConnections?.(), lk.close()));

const KEEP = 1500;
const h = startApi({
  LIVEKIT_API_URL: `http://127.0.0.1:${LK_PORT}`,
  S3_ENDPOINT: `http://127.0.0.1:${S3_PORT}`,
  S3_BUCKET: 'media',
  S3_KEY: 'testkey',
  S3_SECRET: 'testsecret',
  S3_PUBLIC_URL: CDN,
  UPLOAD_VERIFY: '1',
  MUSIC_SWEEP_MS: '200',
  MUSIC_KEEP_MS: String(KEEP),
});
const { call, signUp } = h;
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const until = async (what, fn, ms = 15_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) if (await fn()) return;
  assert.fail(what);
};
const openRoom = async (name) => {
  const owner = await signUp(name);
  return { owner, room: (await ok(call('POST', '/api/rooms', { title: `${name} ${rnd(2)}` }, owner.session), 'oda')).room.id };
};
const ask = (who, room, body = {}) => call('POST', '/api/music/passing', { room, title: 'Parça', seconds: 200, size: 4000, contentType: 'audio/mpeg', ...body }, who.session);
/** The phone's whole step: asks, sends the file, has the track. */
const send = async (who, room, title, seconds = 200) => {
  const a = await ok(ask(who, room, { title, seconds }), title);
  const res = await fetch(a.uploadUrl, { method: a.method, headers: a.headers, body: Buffer.alloc(4000) });
  assert.equal(res.status, 200);
  return { ...a.track, file: keyIn(a.uploadUrl) };
};
const act = (who, room, body) => call('POST', '/api/rooms/music', { room, ...body }, who.session);
const titles = (m) => m.tracks.map((t) => t.title);
const rows = async (who) => (await h.sql.query('SELECT title FROM music_tracks WHERE owner = $1 AND passing_at IS NOT NULL ORDER BY id', [who.user.id])).rows.map((x) => x.title);

describe('telefondaki şarkının geçici kopyası', () => {
  test('sırası gelen şarkı odada çalar; kütüphaneye yazılmaz, eski uygulamanın 50 hakkından düşmez', async () => {
    const { owner, room } = await openRoom('Kısayol Odası');
    const a = await ok(ask(owner, room, { title: 'Birinci', artist: 'Gece Grubu' }), 'istek');
    assert.equal(a.track.artist, 'Gece Grubu');
    // Not sent yet: it can't go on the list.
    assert.deepEqual((await act(owner, room, { action: 'add', tracks: [a.track.id] }))[0], 400, 'dosya gelmeden olmaz');
    await fetch(a.uploadUrl, { method: 'PUT', headers: a.headers, body: Buffer.alloc(4000) });
    const m = (await ok(act(owner, room, { action: 'add', tracks: [a.track.id] }), 'ekle')).music;
    assert.deepEqual(titles(m), ['Birinci']);
    assert.ok(m.startedAt, 'hemen çalar');
    assert.ok(metas.some((x) => x.room === `oda-${room}` && x.metadata.includes('Birinci')), 'odadaki telefonlar duyar');
    assert.deepEqual((await ok(call('GET', '/api/music', null, owner.session), 'kütüphane')).tracks, []);
    await h.sql.query(
      `INSERT INTO music_tracks (owner, title, url, seconds, size) SELECT $1, 'Eski ' || n, $2 || n || '.mp3', 100, 10 FROM generate_series(1, 49) n`,
      [owner.user.id, `${CDN}/music/${owner.user.id}/eski`],
    );
    const old = { title: 'Eski 50', url: `${CDN}/music/${owner.user.id}/eski50.mp3`, seconds: 100, size: 10 };
    stored.set(`music/${owner.user.id}/eski50.mp3`, { size: 10, type: 'audio/mpeg' });
    await ok(call('POST', '/api/music', old, owner.session), 'ellinci eski parça');
    assert.equal((await call('POST', '/api/music', old, owner.session))[0], 409, 'eski uygulamanın sınırı yerinde');
  });

  test('uygunsuz istek dosya gönderilmeden reddedilir; başkasının kopyası çalınamaz', async () => {
    const { owner, room } = await openRoom('Ret Odası');
    const nobody = await signUp('Dinleyen');
    const st = async (who, body) => (await ask(who, room, body))[0];
    assert.equal(await st(nobody), 403, 'odada yetkisi olmayan');
    assert.equal(await st(owner, { seconds: 4 }), 400);
    assert.equal(await st(owner, { seconds: 1201 }), 400);
    assert.equal(await st(owner, { size: 21 * 1024 * 1024 }), 400);
    assert.equal(await st(owner, { contentType: 'video/mp4' }), 400);
    assert.notEqual(await st(owner, { title: 'Ara 0532 123 45 67' }), 200, 'adında telefon numarası');
    assert.equal((await ask(owner, crypto.randomUUID()))[0], 404, 'olmayan oda');
    assert.deepEqual(await rows(owner), [], 'hiçbir şey yazılmadı');
    const other = await openRoom('Başka Oda');
    const t = await send(other.owner, other.room, 'Başkasınınki');
    assert.equal((await act(owner, room, { action: 'add', tracks: [t.id] }))[0], 404);
    // A file that isn't what was announced goes, and so does its row.
    const a = await ok(ask(owner, room, { title: 'Yanlış' }), 'istek');
    await fetch(a.uploadUrl, { method: 'PUT', headers: { ...a.headers, 'content-type': 'text/html' }, body: Buffer.alloc(100) });
    assert.equal((await act(owner, room, { action: 'play', track: a.track.id }))[0], 400);
    await until('gelmeyen dosyanın satırı silinir', async () => !(await rows(owner)).length);
  });

  test('çalan ve sıradaki durur; çalınmış olan, listeden çıkan ve durdurulan depodan silinir, eski kütüphane kalır', async () => {
    const { owner, room } = await openRoom('Süpürme Odası');
    const keep = `music/${owner.user.id}/kalan.mp3`;
    stored.set(keep, { size: 10, type: 'audio/mpeg' });
    const lib = (await ok(call('POST', '/api/music', { title: 'Kütüphanedeki', url: `${CDN}/${keep}`, seconds: 100, size: 10 }, owner.session), 'eski')).track;
    const one = await send(owner, room, 'Kısa', 5);
    const two = await send(owner, room, 'Uzun');
    const three = await send(owner, room, 'Sıradaki');
    await ok(act(owner, room, { action: 'add', tracks: [one.id, two.id, three.id, lib.id] }), 'ekle');
    // 5 s song, then KEEP: only it goes. What plays and what waits is older than KEEP by then and stays.
    await until('çalınmış şarkı silinir', () => !stored.has(one.file));
    assert.deepEqual(await rows(owner), ['Uzun', 'Sıradaki']);
    assert.ok(stored.has(two.file) && stored.has(three.file));
    const m = (await ok(call('GET', `/api/rooms/music?room=${room}`, null, owner.session), 'oku')).music;
    assert.deepEqual(titles(m), ['Uzun', 'Sıradaki', 'Kütüphanedeki'], 'müzik sürer');
    // Taken off the list.
    await ok(act(owner, room, { action: 'remove', key: m.tracks[1].key }), 'çıkar');
    await until('listeden çıkan silinir', () => !stored.has(three.file));
    assert.ok(stored.has(two.file));
    // Stopped: nobody needs the rest. Within KEEP it can still be started again without a new file.
    await ok(act(owner, room, { action: 'stop' }), 'durdur');
    await ok(act(owner, room, { action: 'play', track: two.id }), 'hemen yeniden');
    await ok(act(owner, room, { action: 'stop' }), 'durdur');
    await until('durdurulan silinir', () => !stored.has(two.file));
    assert.deepEqual(await rows(owner), []);
    assert.equal((await act(owner, room, { action: 'play', track: two.id }))[0], 404, 'telefon yeniden gönderir');
    assert.ok(stored.has(keep), 'eski uygulamanın şarkısı yerinde');
    assert.deepEqual((await ok(call('GET', '/api/music', null, owner.session), 'kütüphane')).tracks.map((t) => t.title), ['Kütüphanedeki']);
  });

  test('duraklatılan şarkı silinmez; tekrar açıkken çalan durur', async () => {
    const { owner, room } = await openRoom('Duraklatma Odası');
    const a = await send(owner, room, 'Bekleyen', 5);
    await ok(act(owner, room, { action: 'add', tracks: [a.id] }), 'ekle');
    await ok(act(owner, room, { action: 'pause' }), 'duraklat');
    await new Promise((r) => setTimeout(r, KEEP + 1000));
    assert.ok(stored.has(a.file), 'duraklatılmışken durur');
    await ok(act(owner, room, { action: 'repeat', mode: 'one' }), 'tekrar');
    await ok(act(owner, room, { action: 'resume' }), 'sürdür');
    await new Promise((r) => setTimeout(r, 5000 + KEEP + 1000));
    assert.ok(stored.has(a.file), 'tekrar ederken durur');
  });

  test('art arda geçilen şarkılar birikmez: en çok 8 kopya, çalan ve sıradaki hep durur', async () => {
    const { owner, room } = await openRoom('Geçiş Odası');
    const mine = () => [...stored.keys()].filter((k) => k.startsWith(`music/${owner.user.id}/`)).length;
    let last = null;
    for (let i = 1; i <= 12; i++) {
      last = await send(owner, room, `Geçilen ${i}`);
      await ok(act(owner, room, { action: 'play', track: last.id }), `çal ${i}`);
      assert.ok((await rows(owner)).length <= 8, `${i}. şarkıda en çok 8 satır`);
    }
    await until('dosyalar da', () => mine() <= 8);
    assert.ok(stored.has(last.file));
    assert.deepEqual(titles((await ok(call('GET', `/api/rooms/music?room=${room}`, null, owner.session), 'oku')).music).slice(0, 1), ['Geçilen 12']);
  });

  test('ahead: telefon sıradaki bir iki şarkıyı tek istekle değiştirir; çalan ve başkasının şarkısı yerinde kalır', async () => {
    const { owner, room } = await openRoom('Sıra Odası');
    const dj = await signUp('Sıra Dj');
    await ok(call('POST', '/api/rooms/dj', { room, user: dj.user.id, dj: true }, owner.session), 'dj');
    const [a, b, c, d] = [await send(owner, room, 'A'), await send(owner, room, 'B'), await send(owner, room, 'C'), await send(dj, room, 'Dj şarkısı')];
    const list = (m) => [...m.tracks, ...m.others].sort((x, y) => m.order.indexOf(x.key) - m.order.indexOf(y.key)).map((x) => x.title);
    const ahead = async (who, ids, more = {}) => (await ok(act(who, room, { action: 'ahead', tracks: ids, ...more }), 'ahead')).music;
    // Nothing plays: the rows wait, unless a start is asked.
    let m = await ahead(owner, [a.id, b.id]);
    assert.equal(m.startedAt, null);
    m = await ahead(owner, [a.id, b.id], { start: true });
    assert.deepEqual(titles(m), ['A', 'B']);
    assert.ok(m.startedAt);
    await ok(act(dj, room, { action: 'add', tracks: [d.id] }), 'dj ekler');
    // Another song comes next: B gives way, the DJ's row stays and A plays on from where it was.
    const at = m.startedAt;
    m = await ahead(owner, [c.id]);
    assert.deepEqual(list(m), ['A', 'Dj şarkısı', 'C']);
    assert.equal(m.startedAt, at, 'çalan şarkı baştan başlamaz');
    // Asked a moment too late: A already plays, so it doesn't come again.
    assert.deepEqual(list(await ahead(owner, [a.id, b.id])), ['A', 'Dj şarkısı', 'B']);
    assert.deepEqual(list(await ahead(owner, [])), ['A', 'Dj şarkısı']);
    // Nobody touches another person's song this way, whatever start says.
    m = await ahead(dj, [], { start: true });
    assert.deepEqual(list(m), ['A']);
    assert.equal(m.startedAt, at);
    assert.equal((await act(dj, room, { action: 'ahead', tracks: [a.id] }))[0], 404, 'başkasının şarkısı');
    assert.equal((await act(owner, room, { action: 'ahead' }))[0], 400);
  });

  test('hemen çalınacak şarkı: çalamayacak kişiye dosya göndermeden söylenir', async () => {
    const { owner, room } = await openRoom('Yetki Odası');
    const dj = await signUp('Yetki Dj');
    await ok(call('POST', '/api/rooms/dj', { room, user: dj.user.id, dj: true }, owner.session), 'dj');
    assert.equal((await ask(dj, room, { now: true }))[0], 200, 'hiçbir şey çalmıyor');
    const a = await send(owner, room, 'Sahibinki');
    await ok(act(owner, room, { action: 'play', track: a.id }), 'çal');
    const [st, j] = await ask(dj, room, { now: true });
    assert.equal(st, 403);
    assert.match(j.error, /üst yetki/);
    assert.equal((await ask(dj, room))[0], 200, 'sıraya koymak için gönderebilir');
    assert.equal((await ask(owner, room, { now: true }))[0], 200);
  });
});
