// What people send that the server mustn't take as it comes, against a real Postgres and a stand-in bucket that keeps
// what R2 keeps (a client-named Content-Encoding; If-None-Match: * refused once the key exists):
//   - a file stored with an encoding is refused where it is used and never inflated into memory (media.mjs
//     verifyUpload, readStored);
//   - an upload address writes once: the bytes the server checked can't be swapped under the same address
//     (the face check's portrait, a voice clip, an album photo are read back and then used by their address);
//   - the profile photo is a file this person uploaded as one, not an outside address or another file;
//   - an upload budget per person and day;
//   - display names: no invisible or direction characters, no company sender's name (display-name.mjs);
//   - an account reported as under 18 is flagged for staff (alerts.mjs report_minor).
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import zlib from 'node:zlib';

import { rnd, startApi } from './harness.mjs';

const CDN = 'https://pub-guard.r2.dev';
const S3_PORT = 23000 + (process.pid % 900);
/** key → { body, type, enc } */
const stored = new Map();
const bucket = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (!u.searchParams.get('X-Amz-Signature') || !u.pathname.startsWith('/media/')) return res.writeHead(403).end();
  const key = decodeURIComponent(u.pathname.slice('/media/'.length));
  if (req.method === 'PUT') {
    // R2 evaluates a PutObject's If-None-Match atomically: '*' and the key exists is 412.
    if (req.headers['if-none-match'] === '*' && stored.has(key)) {
      req.resume();
      return res.writeHead(412).end('<?xml version="1.0"?><Error><Code>PreconditionFailed</Code></Error>');
    }
    const chunks = [];
    req.on('data', (c) => chunks.push(c)).on('end', () => {
      stored.set(key, { body: Buffer.concat(chunks), type: req.headers['content-type'] ?? '', enc: req.headers['content-encoding'] });
      res.writeHead(200).end();
    });
    return;
  }
  const f = stored.get(key);
  if (req.method === 'DELETE') return void (stored.delete(key), res.writeHead(204).end());
  if (!f) return res.writeHead(404).end('<?xml version="1.0"?><Error><Code>NoSuchKey</Code></Error>');
  const base = { 'content-type': f.type, ...(f.enc ? { 'content-encoding': f.enc } : {}) };
  if (req.method === 'HEAD') return res.writeHead(200, { ...base, 'content-length': String(f.body.length) }).end();
  // `chunked`: no length named (a storage that streams it), so only the bytes themselves can be counted.
  res.writeHead(200, f.chunked ? base : { ...base, 'content-length': String(f.body.length) }).end(f.body);
});
bucket.listen(S3_PORT, '127.0.0.1');
after(() => bucket.close());

const STORAGE = { S3_ENDPOINT: `http://127.0.0.1:${S3_PORT}`, S3_BUCKET: 'media', S3_KEY: 'testkey', S3_SECRET: 'testsecret', S3_PUBLIC_URL: CDN };
const h = startApi({ ...STORAGE, UPLOAD_VERIFY: '1', PUBLIC_URL: 'self', RATE_FILES: '100000', UPLOAD_DAILY_MB: '1' });
const { call, signUp } = h;
const q = (s, p) => h.sql.query(s, p);
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const PHOTO = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(Array.from({ length: 4000 }, (_, i) => (i * 7) % 256))]);
const until = async (fn) => {
  for (let i = 0; i < 60 && !fn(); i++) await new Promise((r) => setTimeout(r, 50));
};
/** A `kind` upload of `body` the way the app does it (`headers` as given), `more`: what a made-up client adds. */
async function upload(a, kind, body = PHOTO, more = {}) {
  const up = await ok(call('POST', '/api/media/upload-url', { kind, contentType: 'image/jpeg', size: body.length }, a.session), 'yükleme adresi');
  const res = await fetch(up.uploadUrl, { method: 'PUT', headers: { ...up.headers, ...more }, body });
  assert.equal(res.status, 200);
  return { ...up, key: up.publicUrl.split('/api/media/f/')[1] };
}

describe('Sıkıştırılmış (kodlanmış) dosya', () => {
  test('profil fotoğrafı olarak reddedilir ve depodan silinir', async () => {
    const a = await signUp('Bomba A');
    const up = await upload(a, 'avatar', zlib.gzipSync(PHOTO), { 'content-encoding': 'gzip' });
    const [st, j] = await call('PATCH', '/api/me', { avatarUrl: up.publicUrl }, a.session);
    assert.equal(st, 400);
    assert.match(j.error, /Sıkıştırılmış dosya yüklenemez/);
    await until(() => !stored.has(up.key));
    assert.equal(stored.has(up.key), false, 'silindi');
    assert.equal((await q('SELECT avatar_url FROM users WHERE id = $1', [a.user.id])).rows[0].avatar_url, null);
  });

  test('sunucu okurken hiç şişirmez; boy söylenmese de sınırdan fazlasını tutmaz', async () => {
    const saved = { ...process.env };
    Object.assign(process.env, STORAGE);
    try {
      const { readStored } = await import('../media.mjs');
      const owner = crypto.randomUUID();
      // Inflated it would fit (500 KB of a 1 MB allowance): it is still never read.
      const key = `voice/${owner}/${rnd(6)}.m4a`;
      stored.set(key, { body: zlib.gzipSync(Buffer.alloc(500 * 1024)), type: 'audio/mp4', enc: 'gzip' });
      await assert.rejects(readStored(key, 1024 * 1024), (e) => e.code === 400 && /Sıkıştırılmış/.test(e.message));
      stored.set(key, { body: zlib.brotliCompressSync(Buffer.alloc(500 * 1024)), type: 'audio/mp4', enc: 'br' });
      await assert.rejects(readStored(key, 1024 * 1024), (e) => e.code === 400);
      // No length named and 3 MB coming: stopped past the 1 MB allowance.
      const big = `voice/${owner}/${rnd(6)}.m4a`;
      stored.set(big, { body: Buffer.alloc(3 * 1024 * 1024), type: 'audio/mp4', chunked: true });
      await assert.rejects(readStored(big, 1024 * 1024), (e) => e.code === 400 && /en fazla 1 MB/.test(e.message));
      // A plain file within its allowance reads as it is.
      const fine = `voice/${owner}/${rnd(6)}.m4a`;
      stored.set(fine, { body: PHOTO, type: 'audio/mp4', chunked: true });
      assert.deepEqual(await readStored(fine, 1024 * 1024), PHOTO);
    } finally {
      for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
      Object.assign(process.env, saved);
    }
  });
});

describe('Yükleme adresi bir kez yazar', () => {
  test('denetlenen dosyanın baytları aynı adresle değiştirilemez; yönetici türleri eskisi gibi', async () => {
    const a = await signUp('Takas A');
    const up = await upload(a, 'avatar');
    assert.equal(up.headers['if-none-match'], '*', 'telefon başlığı olduğu gibi gönderir');
    assert.match(up.uploadUrl, /X-Amz-SignedHeaders=content-length%3Bhost%3Bif-none-match(&|$)/, 'imzalı: gönderilmeden yükleme olmaz');
    await ok(call('PATCH', '/api/me', { avatarUrl: up.publicUrl }, a.session), 'fotoğraf');
    // Another picture of the same length through the same address (it is still within its 10 minutes).
    const other = Buffer.from(PHOTO).fill(7, 4);
    assert.equal((await fetch(up.uploadUrl, { method: 'PUT', headers: up.headers, body: other })).status, 412);
    assert.deepEqual(Buffer.from(await (await fetch(up.publicUrl)).arrayBuffer()), PHOTO, 'denetlenen baytlar duruyor');

    const admin = await signUp('Takas Yönetici');
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
    const staff = await ok(call('POST', '/api/media/upload-url', { kind: 'notice', contentType: 'image/jpeg', size: 1000 }, admin.session), 'duyuru');
    assert.deepEqual(staff.headers, { 'content-type': 'image/jpeg' });
    assert.match(staff.uploadUrl, /X-Amz-SignedHeaders=content-length%3Bhost(&|$)/);
  });
});

describe('Profil fotoğrafı', () => {
  test('yalnız kişinin kendi yüklediği profil (ya da albüm) fotoğrafı', async () => {
    const a = await signUp('Foto A');
    const b = await signUp('Foto B');
    for (const [url, what] of [
      ['https://tracker.example/p.jpg?u=1', 'dış adres'],
      [`${CDN}/avatar/${b.user.id}/${rnd(6)}.jpg`, 'başkasının fotoğrafı'],
      [(await upload(a, 'dm')).publicUrl, 'sohbet fotoğrafı'],
    ]) {
      const [st, j] = await call('PATCH', '/api/me', { avatarUrl: url }, a.session);
      assert.equal(st, 400, what);
      assert.match(j.error, /uygulamadan yükleyip/, what);
    }
    const mine = await upload(a, 'avatar');
    assert.equal((await ok(call('PATCH', '/api/me', { avatarUrl: mine.publicUrl }, a.session), 'kendi fotoğrafı')).user.avatarUrl, mine.publicUrl);
    const album = await upload(a, 'album');
    await ok(call('PATCH', '/api/me', { avatarUrl: album.publicUrl }, a.session), 'albüm fotoğrafı');
    await ok(call('PATCH', '/api/me', { avatarUrl: null }, a.session), 'kaldır');
  });
});

describe('Günlük yükleme sınırı', () => {
  test('kişi başına günde UPLOAD_DAILY_MB; yönetici sınırsız', async () => {
    const a = await signUp('Kota A');
    const size = 600 * 1024;
    await ok(call('POST', '/api/media/upload-url', { kind: 'moment', contentType: 'image/jpeg', size }, a.session), 'ilk');
    const [st, j] = await call('POST', '/api/media/upload-url', { kind: 'moment', contentType: 'image/jpeg', size }, a.session);
    assert.equal(st, 429);
    assert.match(j.error, /Bugün en fazla 1 MB dosya yükleyebilirsin; yarın tekrar dene/);
    // Someone else's budget is their own.
    await ok(call('POST', '/api/media/upload-url', { kind: 'moment', contentType: 'image/jpeg', size }, (await signUp('Kota B')).session), 'başka kişi');
    const admin = await signUp('Kota Yönetici');
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
    for (let i = 0; i < 3; i++) await ok(call('POST', '/api/media/upload-url', { kind: 'notice', contentType: 'image/jpeg', size }, admin.session), 'yönetici');
  });
});

describe('Görünen ad', () => {
  test('şirketin gönderici adları alınmaz; görünmez ve yön karakterleri atılır', async () => {
    const a = await signUp('Ad A');
    for (const name of ['SimilarClub Sistem', 'Similar​Ekibi', 'S1milar Club', 'D e s t e k', 'Destek Ekibi', 'Admin', 'Similar Ekibi ✔️']) {
      const [st, j] = await call('PATCH', '/api/me', { name }, a.session);
      assert.equal(st, 400, name);
      assert.match(j.error, /ekibine ayrılmış/, name);
    }
    assert.equal((await q('SELECT name FROM users WHERE id = $1', [a.user.id])).rows[0].name, 'Ad A');
    // Right-to-left override: shown as 'sistem', kept as what it is without the override.
    assert.equal((await ok(call('PATCH', '/api/me', { name: '‮metsis' }, a.session), 'yön')).user.name, 'metsis');
    assert.equal((await ok(call('PATCH', '/api/me', { name: 'Ay​şe⁦ Nur' }, a.session), 'görünmez')).user.name, 'Ayşe Nur');
    // A word that only starts like one, a room's own role, and an emoji joined with a zero-width joiner, stay.
    for (const name of ['Destekçi Ali', 'Badminton', 'Oda Yöneticisi', 'Kerem 👨‍👩‍👧']) assert.equal((await ok(call('PATCH', '/api/me', { name }, a.session), name)).user.name, name);
    // Staff's own accounts may carry it.
    const mod = await signUp('Moderatör');
    await q("UPDATE users SET role = 'moderator' WHERE id = $1", [mod.user.id]);
    assert.equal((await ok(call('PATCH', '/api/me', { name: 'Similar Destek' }, mod.session), 'ekip')).user.name, 'Similar Destek');
  });

  test('girişte verilen böyle bir ad hesabı Yeni üye olarak açar', async () => {
    const s = await signUp('SimilarClub Sistem');
    assert.equal((await q('SELECT name FROM users WHERE id = $1', [s.user.id])).rows[0].name, 'Yeni üye');
    const t = await signUp('Zeynep‏');
    assert.equal((await q('SELECT name FROM users WHERE id = $1', [t.user.id])).rows[0].name, 'Zeynep');
  });
});

describe('18 yaş altı şikâyeti', () => {
  test('ekibe uyarı olarak çıkar; şikâyete bakılınca kalkar', async () => {
    const target = await signUp('Şüpheli Genç');
    const r1 = await signUp('Şikâyetçi 1');
    const r2 = await signUp('Şikâyetçi 2');
    const admin = await signUp('Uyarı Yönetici');
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
    const minorAlert = async () => (await ok(call('GET', '/api/admin/alerts', null, admin.session), 'uyarılar')).warnings.find((w) => w.code === 'report_minor');
    await ok(call('POST', '/api/report', { type: 'user', id: target.user.id, reason: 'Taciz / hakaret', note: 'Odada herkese küfretti.' }, r1.session), 'başka şikâyet');
    assert.equal(await minorAlert(), undefined);
    await ok(call('POST', '/api/report', { type: 'user', id: target.user.id, reason: 'Reşit değil' }, r1.session), 'şikâyet 1');
    await ok(call('POST', '/api/report', { type: 'user', id: target.user.id, reason: '18 yaşından küçük olabilir', note: 'Lisede okuduğunu söyledi.' }, r2.session), 'şikâyet 2');
    const w = await minorAlert();
    assert.ok(w, 'uyarı var');
    assert.deepEqual(w.details.map((d) => [d.user, d.reporters]), [[target.user.id, 2]]);
    await q("UPDATE reports SET status = 'dismissed', handled_by = $2, handled_at = now() WHERE target_id = $1", [target.user.id, admin.user.id]);
    assert.equal(await minorAlert(), undefined);
  });
});
