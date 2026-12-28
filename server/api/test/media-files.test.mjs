// Stored files are opened at this server, not at the storage's public address (core.mjs filesOut/filesIn,
// media.mjs sendFile): against a real Postgres and a stand-in bucket. Phones get and send this server's address,
// the database keeps the storage's; the file itself comes through GET /api/media/f/<key>, whole or in parts,
// as the type of its ending.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

import { rnd, startApi } from './harness.mjs';

const CDN = 'https://pub-test.r2.dev';
const S3_PORT = 21000 + (process.pid % 900);
/** The bucket: key → { body, type }. Signed requests only; GET answers ranges like the real one. */
const stored = new Map();
let down = false;
const bucket = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (down) return res.writeHead(500).end();
  if (!u.searchParams.get('X-Amz-Signature') || !u.pathname.startsWith('/media/')) return res.writeHead(403).end();
  const key = decodeURIComponent(u.pathname.slice('/media/'.length));
  if (req.method === 'PUT') {
    // Like R2: a write-once upload over a key that is there is a 412.
    if (req.headers['if-none-match'] === '*' && stored.has(key)) return void (req.resume(), res.writeHead(412).end());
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
  const base = { 'content-type': f.type, etag: '"e1"', 'last-modified': 'Tue, 10 Nov 2026 09:00:00 GMT', ...(f.enc ? { 'content-encoding': f.enc } : {}) };
  if (req.method === 'HEAD') return res.writeHead(200, { ...base, 'content-length': String(f.body.length) }).end();
  const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
  if (m) {
    const from = Number(m[1]);
    const to = m[2] ? Math.min(Number(m[2]), f.body.length - 1) : f.body.length - 1;
    if (from >= f.body.length) return res.writeHead(416, { 'content-range': `bytes */${f.body.length}` }).end();
    const part = f.body.subarray(from, to + 1);
    return res.writeHead(206, { ...base, 'content-length': String(part.length), 'content-range': `bytes ${from}-${to}/${f.body.length}` }).end(part);
  }
  res.writeHead(200, { ...base, 'content-length': String(f.body.length) }).end(f.body);
});
bucket.listen(S3_PORT, '127.0.0.1');
after(() => bucket.close());

// The small copies' folder as compose.yaml gives it (a volume a deploy doesn't empty): this file's own.
const THUMBS = fs.mkdtempSync(path.join(os.tmpdir(), 'thumbs-test-'));
after(() => fs.rmSync(THUMBS, { recursive: true, force: true }));
// The folder outlives the API: what an API stopped mid-copy left there two hours ago (thumbs.mjs make's work files),
// which the next API's first copy clears; and what it keeps: an old copy, a copy being made now, a file not its own.
const hex = (n) => crypto.randomBytes(n).toString('hex');
const LEFT = [`${hex(32)}.webp.${hex(6)}.src`, `${hex(32)}.webp.${hex(6)}.webp`];
const OLD_COPY = `${hex(32)}.webp`;
const KEPT = [OLD_COPY, `${hex(32)}.webp.${hex(6)}.src`, 'notlar.txt'];
for (const n of [...LEFT, ...KEPT]) fs.writeFileSync(path.join(THUMBS, n), 'x');
const twoHoursAgo = new Date(Date.now() - 2 * 3600_000);
for (const n of [...LEFT, OLD_COPY, 'notlar.txt']) fs.utimesSync(path.join(THUMBS, n), twoHoursAgo, twoHoursAgo);
const h = startApi({ S3_ENDPOINT: `http://127.0.0.1:${S3_PORT}`, S3_BUCKET: 'media', S3_KEY: 'testkey', S3_SECRET: 'testsecret', S3_PUBLIC_URL: CDN, UPLOAD_VERIFY: '1', PUBLIC_URL: 'self', RATE_FILES: '100000', THUMBS_DIR: THUMBS });
const { call, member: signUp } = h;
const q = (s, p) => h.sql.query(s, p);
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const PHOTO = Buffer.from(Array.from({ length: 5000 }, (_, i) => (i * 7) % 256));
/** Uploads `body` as my avatar the way the app does (`more`: headers a made-up client adds); the address the
 *  app was given for it. */
async function upload(a, body = PHOTO, type = 'image/jpeg', more = {}) {
  const up = await ok(call('POST', '/api/media/upload-url', { kind: 'avatar', contentType: 'image/jpeg', size: body.length }, a.session), 'yükleme adresi');
  assert.equal((await fetch(up.uploadUrl, { method: 'PUT', headers: { 'content-type': type, ...more }, body })).status, 200);
  return up.publicUrl;
}

describe('Dosyalar bu sunucudan açılır', () => {
  test('telefon bu sunucunun adresini alır ve gönderir; veritabanında deponun adresi durur', async () => {
    const a = await signUp('Dosya A');
    const b = await signUp('Dosya B');
    const url = await upload(a);
    assert.ok(url.startsWith(`${h.base}/api/media/f/avatar/${a.user.id}/`), 'yükleme cevabında bu sunucunun adresi');
    assert.ok(!url.includes('r2.dev'));
    const me = await ok(call('PATCH', '/api/me', { avatarUrl: url }, a.session), 'kaydet');
    assert.equal(me.user.avatarUrl, url);
    const kept = (await q('SELECT avatar_url FROM users WHERE id = $1', [a.user.id])).rows[0].avatar_url;
    assert.ok(kept.startsWith(`${CDN}/avatar/${a.user.id}/`), 'veritabanında deponun adresi');
    // Everyone is shown it at this server: my own profile, another person's view, the people list.
    assert.equal((await ok(call('GET', '/api/me', null, a.session), 'ben')).user.avatarUrl, url);
    assert.equal((await ok(call('GET', `/api/user?id=${a.user.id}`, null, b.session), 'profil')).user.avatarUrl, url);
    const seen = (await ok(call('GET', '/api/discover?list=new', null, b.session), 'liste')).users.find((u) => u.id === a.user.id);
    assert.equal(seen.avatarUrl, url);
    // An address in the stored form (an older app's saved state) is still taken.
    assert.equal((await ok(call('PATCH', '/api/me', { avatarUrl: kept }, a.session), 'eski biçim')).user.avatarUrl, url);
  });

  test('dosya bütün ya da parça parça gelir; türü uzantısından, tarayıcıda çalışmaz biçimde', async () => {
    const a = await signUp('Dosya C');
    // Uploaded claiming to be a web page: it still goes out as the picture its ending says.
    const url = await upload(a, PHOTO, 'text/html');
    const res = await fetch(url);
    assert.equal(res.status, 200);
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), PHOTO);
    assert.equal(res.headers.get('content-type'), 'image/jpeg');
    assert.equal(res.headers.get('content-length'), String(PHOTO.length));
    assert.match(res.headers.get('cache-control'), /public, max-age=31536000, immutable/);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.match(res.headers.get('content-security-policy'), /sandbox/);
    assert.equal(res.headers.get('accept-ranges'), 'bytes');

    const part = await fetch(url, { headers: { range: 'bytes=10-19' } });
    assert.equal(part.status, 206);
    assert.equal(part.headers.get('content-range'), `bytes 10-19/${PHOTO.length}`);
    assert.deepEqual(Buffer.from(await part.arrayBuffer()), PHOTO.subarray(10, 20));
    assert.equal((await fetch(url, { headers: { range: `bytes=${PHOTO.length + 5}-` } })).status, 416);

    const head = await fetch(url, { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal(head.headers.get('content-length'), String(PHOTO.length));
    assert.equal((await head.arrayBuffer()).byteLength, 0);
  });

  test('kodlanmış diye yüklenen dosya hiç gönderilmez (şişirilip sınırsız gitmez); bağlantı bozulmaz', async () => {
    const a = await signUp('Dosya E');
    // The upload address signs only the length, so a made-up client can name an encoding; the storage keeps it.
    // Read here it would be inflated without a bound (media-guard.test.mjs): it isn't sent at all.
    const packed = zlib.gzipSync(PHOTO);
    const url = await upload(a, packed, 'image/jpeg', { 'content-encoding': 'gzip' });
    const res = await fetch(url);
    assert.equal(res.status, 404);
    assert.equal(res.headers.get('content-encoding'), null);
    assert.equal((await fetch(url, { method: 'HEAD' })).status, 404);
    // Named gzip but isn't: the same, and the next request is answered as usual.
    const bad = await upload(a, PHOTO, 'image/jpeg', { 'content-encoding': 'gzip' });
    assert.equal((await fetch(bad)).status, 404);
    assert.deepEqual(Buffer.from(await (await fetch(await upload(a))).arrayBuffer()), PHOTO);
    assert.equal((await call('GET', '/api/health'))[0], 200);
  });

  test('olmayan dosya ve dosya olmayan yol 404; depo cevap vermezse 502; giriş gerekmez', async () => {
    const a = await signUp('Dosya D');
    const url = await upload(a);
    // No session is sent by an <Image>: the address alone opens it (a key can't be guessed).
    assert.equal((await fetch(url)).status, 200);
    const base = `${h.base}/api/media/f`;
    assert.equal((await fetch(`${base}/avatar/${a.user.id}/yok-${rnd(4)}.jpg`)).status, 404);
    for (const bad of ['', 'avatar', `avatar/${a.user.id}`, `gizli/${a.user.id}/a.jpg`, `avatar/${a.user.id}/a/b.jpg`, 'avatar/..%2F..%2Fetc/passwd', `avatar/${a.user.id}/%00.jpg`, '%E0%A4%A']) {
      assert.equal((await fetch(`${base}/${bad}`)).status, 404, bad);
    }
    assert.equal((await fetch(url, { method: 'POST' })).status, 404, 'yalnızca okunur');
    down = true;
    try {
      assert.equal((await fetch(url)).status, 502);
    } finally {
      down = false;
    }
  });

  test('geri alınan sohbet fotoğrafı artık açılmaz (küçüğü de); şikâyet edilmişse yetkililer için kalır', async () => {
    const [a, b] = await Promise.all([signUp('Foto Geri A'), signUp('Foto Geri B')]);
    await q('INSERT INTO follows (follower, followee) VALUES ($1, $2), ($2, $1) ON CONFLICT DO NOTHING', [a.user.id, b.user.id]);
    const chatPhoto = async () => {
      const up = await ok(call('POST', '/api/media/upload-url', { kind: 'dm', contentType: 'image/jpeg', size: PHOTO.length }, a.session), 'yükleme adresi');
      assert.equal((await fetch(up.uploadUrl, { method: 'PUT', headers: { 'content-type': 'image/jpeg' }, body: PHOTO })).status, 200);
      const m = (await ok(call('POST', '/api/messages', { to: b.user.id, ref: rnd(6), image: up.publicUrl }, a.session), 'fotoğraf')).message;
      assert.equal(m.image, up.publicUrl);
      return { url: up.publicUrl, id: m.id };
    };
    const shown = await chatPhoto();
    const gone = await chatPhoto();
    assert.equal((await fetch(gone.url)).status, 200, 'geri alınmadan açılır');
    await ok(call('POST', '/api/messages/unsend', { id: gone.id }, a.session), 'geri al');
    const res = await fetch(gone.url);
    assert.equal(res.status, 404, 'geri alınınca açılmaz');
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal((await fetch(gone.url, { method: 'HEAD' })).status, 404);
    assert.equal((await fetch(`${gone.url}?w=320`)).status, 404, 'küçük kopyası da');
    assert.equal((await fetch(shown.url)).status, 200, 'diğer fotoğraf açılır');
    // The file itself stays in the storage (moderation).
    assert.ok([...stored.keys()].some((k) => gone.url.endsWith(k)));

    // Reported before it was taken back: the report's copy keeps it open for the staff.
    const kept = await chatPhoto();
    await ok(call('POST', '/api/report', { type: 'message', id: String(kept.id), reason: 'Uygunsuz içerik' }, b.session), 'şikâyet');
    await ok(call('POST', '/api/messages/unsend', { id: kept.id }, a.session), 'geri al');
    assert.equal((await fetch(kept.url)).status, 200, 'şikâyet kanıtı açılır');
  });

  test('küçük çizilen fotoğraf: ?w=320 küçük WebP, başka ölçü ve okunmayan dosya olduğu gibi; silinince küçüğü de gider', async (t) => {
    const py = process.env.PYTHON || 'python3';
    const make = spawnSync(py, ['-I', '-c', "import sys,io\nfrom PIL import Image\nb=io.BytesIO()\nImage.effect_noise((640,800),60).convert('RGB').save(b,'JPEG',quality=85)\nsys.stdout.buffer.write(b.getvalue())"], { maxBuffer: 1 << 24 });
    if (make.status !== 0) return t.skip('Pillow yok');
    const a = await signUp('Dosya E');
    const url = await upload(a, make.stdout);
    // The first answer may be the whole photo, while its copy is made.
    let small = await fetch(`${url}?w=320`);
    assert.equal(small.status, 200);
    for (let i = 0; i < 100 && small.headers.get('content-type') !== 'image/webp'; i++) {
      await new Promise((r) => setTimeout(r, 100));
      small = await fetch(`${url}?w=320`);
    }
    assert.equal(small.headers.get('content-type'), 'image/webp');
    assert.match(small.headers.get('cache-control'), /max-age=31536000, immutable/);
    const bytes = Buffer.from(await small.arrayBuffer());
    assert.ok(bytes.length < make.stdout.length / 2, `${bytes.length} / ${make.stdout.length}`);
    assert.equal(bytes.subarray(8, 12).toString(), 'WEBP');
    for (const w of ['100', '3200', '']) assert.equal((await fetch(`${url}?w=${w}`)).headers.get('content-type'), 'image/jpeg', w);
    // Not a picture (made-up bytes named .jpg): as it is stored, but not kept for a year under the small copy's
    // address (a whole photo sent while its copy was being made would stay in a browser's cache in its place).
    const broken = await fetch(`${await upload(a)}?w=320`);
    assert.deepEqual(Buffer.from(await broken.arrayBuffer()), PHOTO);
    assert.equal(broken.headers.get('cache-control'), 'public, max-age=600');
    // Kept in THUMBS_DIR, where a deploy doesn't empty it.
    assert.ok(fs.readdirSync(THUMBS).some((n) => /^[0-9a-f]{64}\.webp$/.test(n) && n !== OLD_COPY), 'küçük kopya THUMBS_DIR klasöründe');
    // This API's first copy cleared what a stopped one left mid-copy, and nothing else.
    for (let i = 0; i < 50 && LEFT.some((n) => fs.existsSync(path.join(THUMBS, n))); i++) await new Promise((r) => setTimeout(r, 100));
    for (const n of LEFT) assert.ok(!fs.existsSync(path.join(THUMBS, n)), `yarım kalan iş dosyası silinmedi: ${n}`);
    for (const n of KEPT) assert.ok(fs.existsSync(path.join(THUMBS, n)), `silinmemesi gereken dosya silindi: ${n}`);
    // Replaced: the old photo and its small copy are gone (both addresses 404).
    await ok(call('PATCH', '/api/me', { avatarUrl: url }, a.session), 'kaydet');
    await ok(call('PATCH', '/api/me', { avatarUrl: await upload(a) }, a.session), 'değiştir');
    for (let i = 0; i < 50 && (await fetch(`${url}?w=320`)).status === 200; i++) await new Promise((r) => setTimeout(r, 100));
    assert.equal((await fetch(`${url}?w=320`)).status, 404);
  });

  test('çerçeve resmi: ?w=640 aynı ölçüde hafif WebP; hareketli resim ve başka ölçü olduğu gibi; kopyalar önceden hazırlanır', async (t) => {
    const py = process.env.PYTHON || 'python3';
    const draw = (code) => spawnSync(py, ['-I', '-c', `import sys,io\nfrom PIL import Image\nb=io.BytesIO()\n${code}\nsys.stdout.buffer.write(b.getvalue())`], { maxBuffer: 1 << 24 });
    const size = (buf) => JSON.parse(spawnSync(py, ['-I', '-c', "import sys,io,json\nfrom PIL import Image\ni=Image.open(io.BytesIO(sys.stdin.buffer.read()))\nprint(json.dumps([i.format,i.size[0],i.size[1],i.mode,i.convert('RGBA').getpixel((0,0))[3]]))"], { input: buf }).stdout.toString());
    // A see-through picture with an uneven drawing on it, like a frame's.
    const frame = (px) => draw(`i=Image.new('RGBA',(${px},${px}),(0,0,0,0))\nn=Image.effect_noise((${px >> 1},${px >> 1}),40).convert('RGBA')\ni.paste(n,(${px >> 2},${px >> 2}))\ni.save(b,'PNG')`);
    const png = frame(512);
    if (png.status !== 0) return t.skip('Pillow yok');
    const put = (name, body, type) => {
      const key = `shopframe/${crypto.randomUUID()}/${name}`;
      stored.set(key, { body, type });
      return `${h.base}/api/media/f/${key}`;
    };
    const until = async (url) => {
      let r = await fetch(url);
      for (let i = 0; i < 100 && r.headers.get('content-type') !== 'image/webp'; i++) {
        await new Promise((s) => setTimeout(s, 100));
        r = await fetch(url);
      }
      return r;
    };
    const still = put('a.png', png.stdout, 'image/png');
    const light = await until(`${still}?w=640`);
    assert.match(light.headers.get('cache-control'), /max-age=31536000, immutable/);
    const bytes = Buffer.from(await light.arrayBuffer());
    assert.ok(bytes.length < png.stdout.length * 0.75, `${bytes.length} / ${png.stdout.length}`);
    assert.deepEqual(size(bytes), ['WEBP', 512, 512, 'RGBA', 0], 'aynı ölçü, saydamlığı durur');
    // A larger one comes down to 640; the size of the icons isn't a frame's.
    assert.deepEqual(size(Buffer.from(await (await until(`${put('b.png', frame(1024).stdout, 'image/png')}?w=640`)).arrayBuffer())).slice(1, 3), [640, 640]);
    assert.equal((await fetch(`${still}?w=320`)).headers.get('content-type'), 'image/png');
    // A moving WebP goes out as it is stored, every frame of it.
    const moving = draw("a=[Image.new('RGBA',(128,128),c) for c in ((255,0,0,90),(0,255,0,90))]\na[0].save(b,'WEBP',save_all=True,append_images=a[1:],duration=80)").stdout;
    assert.deepEqual(Buffer.from(await (await fetch(`${put('c.webp', moving, 'image/webp')}?w=640`)).arrayBuffer()), moving);

    // Made ahead (thumbs.mjs warmThumbs), so the first phone doesn't wait: once each, foreign addresses skipped.
    const saved = { ...process.env };
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'thumbs-warm-'));
    Object.assign(process.env, { S3_ENDPOINT: `http://127.0.0.1:${S3_PORT}`, S3_BUCKET: 'media', S3_KEY: 'testkey', S3_SECRET: 'testsecret', S3_PUBLIC_URL: CDN, PUBLIC_URL: h.base, THUMBS_DIR: dir });
    try {
      const { warmThumbs } = await import('../thumbs.mjs?onceden');
      const cdn = `${CDN}/${new URL(still).pathname.slice('/api/media/f/'.length)}`;
      assert.equal(await warmThumbs([cdn, null, undefined, 'https://baska.example/shopframe/x.png']), 1);
      assert.equal(fs.readdirSync(dir).filter((n) => /^[0-9a-f]{64}\.webp$/.test(n)).length, 1);
      assert.equal(await warmThumbs([cdn]), 0, 'bir daha yapılmaz');
      assert.equal(await warmThumbs([`${CDN}/shopframe/${crypto.randomUUID()}/d.png`], () => false), 0, 'durdurulunca bırakır');
    } finally {
      for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
      Object.assign(process.env, saved);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('küçük kopyaların klasörü: THUMBS_DIR, yazılamıyorsa geçici klasör', async () => {
    const { thumbsDir } = await import('../thumbs.mjs');
    const tmp = path.join(os.tmpdir(), 'similar-thumbs');
    assert.equal(thumbsDir(THUMBS), THUMBS);
    assert.equal(thumbsDir(undefined), tmp);
    assert.equal(thumbsDir(''), tmp);
    // A volume mounted with an owner this process isn't: here a folder under a file, which nobody can make.
    const file = path.join(THUMBS, 'dosya.txt');
    fs.writeFileSync(file, 'x');
    assert.equal(thumbsDir(path.join(file, 'kopyalar')), tmp);
  });

  test('depo denetimi telefonların yolunu da dener', async () => {
    const { storageCheck } = await import('../media.mjs');
    const saved = { ...process.env };
    const pub = http.createServer((req, res) => res.writeHead(stored.has(decodeURIComponent(req.url.slice(1))) ? 200 : 404).end());
    await new Promise((r) => pub.listen(S3_PORT + 1, '127.0.0.1', r));
    Object.assign(process.env, { S3_ENDPOINT: `http://127.0.0.1:${S3_PORT}`, S3_BUCKET: 'media', S3_KEY: 'testkey', S3_SECRET: 'testsecret', S3_PUBLIC_URL: `http://127.0.0.1:${S3_PORT + 1}`, PUBLIC_URL: h.base, API_PORT: new URL(h.base).port });
    try {
      assert.match(await storageCheck(), /^yükleme 200, açık adres 200, uygulama adresi 200, tek yazım 412, silme 204/);
      assert.ok(![...stored.keys()].some((k) => k.includes('depo-denetimi')), 'deneme dosyası silindi');
    } finally {
      for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
      Object.assign(process.env, saved);
      pub.close();
    }
  });
});
