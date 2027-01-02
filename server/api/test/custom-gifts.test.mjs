// Yönetim › Hediyeler (custom-gifts.mjs) against a real Postgres and a stand-in bucket: an admin adds a gift with
// its icon and video, the catalog hands it to every phone (an older app's filters skip it), it is sent at the
// server's price, its price, shelf, order and on/off change without an app update, a transparent source is turned
// into the stacked video on the server (one without transparency is refused: no background removal), and a deleted
// gift is gone from the shelves while its history stays. Every step is audited. The video checks need ffmpeg (CI
// installs it); without it those tests are skipped.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import zlib from 'node:zlib';

import { convertArgs, imageInfo, svgaInfo, visibleBox } from '../custom-gifts.mjs';
import { startApi } from './harness.mjs';

const CDN = 'https://pub-test.r2.dev';
const S3_PORT = 22000 + (process.pid % 900);
/** The bucket: key → { body, type }. Signed requests only; GET answers ranges like the real one. */
const stored = new Map();
const bucket = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (!u.searchParams.get('X-Amz-Signature') || !u.pathname.startsWith('/media/')) return res.writeHead(403).end();
  const key = decodeURIComponent(u.pathname.slice('/media/'.length));
  if (req.method === 'PUT') {
    const chunks = [];
    req.on('data', (c) => chunks.push(c)).on('end', () => {
      stored.set(key, { body: Buffer.concat(chunks), type: req.headers['content-type'] ?? '' });
      res.writeHead(200).end();
    });
    return;
  }
  const f = stored.get(key);
  if (req.method === 'DELETE') return void (stored.delete(key), res.writeHead(204).end());
  if (!f) return res.writeHead(404).end('<?xml version="1.0"?><Error><Code>NoSuchKey</Code></Error>');
  const base = { 'content-type': f.type, etag: '"e1"' };
  if (req.method === 'HEAD') return res.writeHead(200, { ...base, 'content-length': String(f.body.length) }).end();
  const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
  if (m) {
    const from = Number(m[1]);
    const to = m[2] ? Math.min(Number(m[2]), f.body.length - 1) : f.body.length - 1;
    const part = f.body.subarray(from, to + 1);
    return res.writeHead(206, { ...base, 'content-length': String(part.length), 'content-range': `bytes ${from}-${to}/${f.body.length}` }).end(part);
  }
  res.writeHead(200, { ...base, 'content-length': String(f.body.length) }).end(f.body);
});
bucket.listen(S3_PORT, '127.0.0.1');
after(() => bucket.close());

const h = startApi({
  S3_ENDPOINT: `http://127.0.0.1:${S3_PORT}`,
  S3_BUCKET: 'media',
  S3_KEY: 'testkey',
  S3_SECRET: 'testsecret',
  S3_PUBLIC_URL: CDN,
  UPLOAD_VERIFY: '1',
  PUBLIC_URL: 'self',
  RATE_FILES: '100000',
  CUSTOM_GIFTS_POLL_MS: '200',
});
const { call } = h;
const q = (s, p) => h.sql.query(s, p);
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- Files ---------------------------------------------------------------------------------------------------
/** A PNG of w × h: a pink disc, transparent around it (alpha) or on white (no alpha channel). */
/** A square PNG of random colour (it doesn't compress) with a transparent ground: a detailed icon, ~4 MB at 1024. */
function noisyPng(w) {
  const row = w * 4 + 1;
  const raw = crypto.randomBytes(row * w);
  for (let y = 0; y < w; y++) {
    raw[y * row] = 0;
    for (let x = 0; x < w; x++) raw[y * row + 1 + x * 4 + 3] = (x - w / 2) ** 2 + (y - w / 2) ** 2 < (w / 3) ** 2 ? 255 : 0;
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE((zlib.crc32?.(body) ?? 0) >>> 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(w, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

function png(w, h, { alpha = true } = {}) {
  const bpp = alpha ? 4 : 3;
  const row = w * bpp + 1;
  const raw = Buffer.alloc(row * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = y * row + 1 + x * bpp;
      const inside = (x - w / 2) ** 2 + (y - h / 2) ** 2 < (w / 3) ** 2;
      raw[o] = 255;
      raw[o + 1] = inside ? 80 : 255;
      raw[o + 2] = inside ? 120 : 255;
      if (alpha) raw[o + 3] = inside ? 255 : 0;
    }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE((zlib.crc32?.(body) ?? 0) >>> 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = alpha ? 6 : 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const ffmpegOk = spawnSync(FFMPEG, ['-version']).status === 0 && spawnSync(process.env.FFPROBE || 'ffprobe', ['-version']).status === 0;
const NO_FFMPEG = ffmpegOk ? false : 'ffmpeg yok';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gift-test-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const ff = (args) => {
  const r = spawnSync(FFMPEG, ['-hide_banner', '-v', 'error', '-y', ...args]);
  assert.equal(r.status, 0, String(r.stderr));
};
/** Test videos: a red box moving on a transparent ground (WebM VP9 with alpha), the same box on black without alpha,
 *  the stacked MP4 the server makes from the first, and two that only look like one (a plain portrait video; a 1:4
 *  picture whose bottom half is colour, not a mask). 2 s each, small. */
const files = {};
function makeFiles() {
  if (!ffmpegOk) return;
  const box = "drawbox=x='20+t*40':y=140:w=120:h=200:color=red@1:t=fill";
  files.source = path.join(dir, 'kaynak.webm');
  ff(['-f', 'lavfi', '-i', `color=c=black@0:s=270x480:r=20:d=2,format=rgba,${box}`, '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-auto-alt-ref', '0', '-b:v', '300k', files.source]);
  files.opaque = path.join(dir, 'opak.webm');
  ff(['-f', 'lavfi', '-i', `color=c=black:s=270x480:r=20:d=2,${box}`, '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuv420p', '-b:v', '300k', files.opaque]);
  // Exported "with alpha" but the background left on: an alpha channel that is nowhere transparent.
  files.opaqueAlpha = path.join(dir, 'opak-alfali.webm');
  ff(['-f', 'lavfi', '-i', `color=c=black:s=270x480:r=20:d=2,format=rgba,${box}`, '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-auto-alt-ref', '0', '-b:v', '300k', files.opaqueAlpha]);
  files.stacked = path.join(dir, 'yigilmis.mp4');
  ff(convertArgs(files.source, files.stacked, 'vp9').slice(4));
  files.plain = path.join(dir, 'duz.mp4');
  ff(['-f', 'lavfi', '-i', 'testsrc=s=540x960:r=20:d=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', files.plain]);
  files.tall = path.join(dir, 'uzun.mp4');
  ff(['-f', 'lavfi', '-i', 'testsrc=s=540x1920:r=20:d=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', files.tall]);
}

// --- SVGA 2.x: a zlib-compressed protobuf MovieEntity (params, images, sprites with per-frame placements) ------
const PYTHON = process.env.PYTHON || 'python3';
const NO_SVGA = ffmpegOk && spawnSync(PYTHON, ['-I', '-c', 'import numpy, PIL']).status === 0 ? false : 'ffmpeg, Python, numpy ya da Pillow yok';
const varint = (n) => {
  const out = [];
  do {
    let b = n % 128;
    n = Math.floor(n / 128);
    if (n) b |= 0x80;
    out.push(b);
  } while (n);
  return Buffer.from(out);
};
const pb = {
  bytes: (f, buf) => Buffer.concat([varint(f * 8 + 2), varint(buf.length), buf]),
  f32: (f, x) => {
    const b = Buffer.alloc(4);
    b.writeFloatLE(x);
    return Buffer.concat([varint(f * 8 + 5), b]);
  },
  int: (f, n) => Buffer.concat([varint(f * 8), varint(n)]),
};
/** An SVGA of `frames` frames at 20 fps: the pink disc (png) sliding to the right on a transparent 200 × 200 canvas. */
function svga(frames = 30, more = []) {
  const params = Buffer.concat([pb.f32(1, 200), pb.f32(2, 200), pb.int(3, 20), pb.int(4, frames)]);
  const image = Buffer.concat([pb.bytes(1, Buffer.from('disc')), pb.bytes(2, png(128, 128))]);
  const frame = (k) =>
    Buffer.concat([
      pb.f32(1, 1),
      pb.bytes(2, Buffer.concat([pb.f32(1, 0), pb.f32(2, 0), pb.f32(3, 100), pb.f32(4, 100)])),
      pb.bytes(3, Buffer.concat([pb.f32(1, 1), pb.f32(2, 0), pb.f32(3, 0), pb.f32(4, 1), pb.f32(5, 10 + k * 2), pb.f32(6, 50)])),
    ]);
  const sprite = Buffer.concat([pb.bytes(1, Buffer.from('disc')), ...Array.from({ length: frames }, (_, k) => pb.bytes(2, frame(k)))]);
  return zlib.deflateSync(Buffer.concat([pb.bytes(1, Buffer.from('2.0')), pb.bytes(2, params), pb.bytes(3, image), pb.bytes(4, sprite), ...more]));
}
/** A picture layer whose picture isn't in the file, and a layer under a matte that isn't. */
const LOST = ['kayip', 'disc'].map((key, i) =>
  pb.bytes(4, Buffer.concat([pb.bytes(1, Buffer.from(key)), pb.bytes(2, Buffer.concat([pb.f32(1, 1), pb.bytes(2, Buffer.concat([pb.f32(3, 50), pb.f32(4, 50)]))])), ...(i ? [pb.bytes(3, Buffer.from('yok.matte'))] : [])])),
);
const NOTE = 'Dosyanın bazı parçaları çizilemedi: 1 resim eksik ya da bozuk, 1 maske eksik. Videoyu izleyip kontrol edin.';

/** Uploads `body` as `kind` the way the app does; the address the app was given for it (this server's). */
async function upload(who, kind, body, type) {
  const up = await ok(call('POST', '/api/media/upload-url', { kind, contentType: type, size: body.length }, who.session), `yükleme adresi ${kind}`);
  assert.equal((await fetch(up.uploadUrl, { method: 'PUT', headers: up.headers, body })).status, 200);
  return up.publicUrl;
}
const keyOfUrl = (url) => url.replace(/^.*\/api\/media\/f\//, '');

let admin;
let alice;
let bob;
/** Another admin: uploads are limited per person and minute (media.mjs), and these tests upload many files. */
const freshAdmin = async () => (admin = await h.account(`Yönetici ${Math.random().toString(36).slice(2, 6)}`, 'admin'));

const catalog = () => ok(call('GET', '/api/catalog'), 'katalog');
const panel = () => ok(call('GET', '/api/admin/gifts', null, admin.session), 'panel');
const send = (giftId, count = 1, who = alice) => call('POST', '/api/gifts/send', { to: bob.user.id, giftId, count, ref: `g-${giftId}-${Math.random().toString(36).slice(2, 12)}` }, who.session);
async function newGift(fields = {}) {
  const icon = await upload(admin, 'gifticon', png(256, 256), 'image/png');
  return (await ok(call('POST', '/api/admin/gifts', { name: `Yıldız ${Math.random().toString(36).slice(2, 6)}`, price: 1500, cat: 'hot', icon, ...fields }, admin.session), 'hediye ekle')).gift;
}
/** Waits until the gift's conversion is over (no job running) and the catalog lists what the panel shows; its panel view. */
async function settled(id, ms = 60_000) {
  const end = Date.now() + ms;
  for (;;) {
    const g = (await panel()).gifts.find((x) => x.id === id);
    if (!g || g.job?.status !== 'processing') {
      // The table is written first, then the server's copy of it is read again: the catalog follows a moment later.
      if (!g?.video || (await catalog()).fx.some((x) => x.id === id && x.url === g.video.url) || Date.now() > end) return g;
    }
    if (Date.now() > end) throw new Error(`${id}: çevirme bitmedi`);
    await sleep(200);
  }
}

describe('Yönetim › Hediyeler', () => {
  // Inside the suite: the API is up by then (startApi's hook).
  before(async () => {
    makeFiles();
    admin = await h.account('Hediye Yöneticisi', 'admin');
    alice = await h.signUp('Hediye Gönderen');
    bob = await h.signUp('Hediye Alan');
    await ok(call('POST', '/api/wallet/test-topup', { amount: 100000, ref: `topup-${Date.now()}` }, alice.session), 'yükleme');
  });

  test('yalnız yönetici: panel, ekleme ve dosya yüklemesi', async () => {
    await refused(call('GET', '/api/admin/gifts', null, alice.session), 403);
    await refused(call('POST', '/api/admin/gifts', { name: 'Olmaz', price: 10, cat: 'hot' }, alice.session), 403);
    for (const kind of ['gifticon', 'giftvideo', 'giftsource']) {
      await refused(call('POST', '/api/media/upload-url', { kind, contentType: kind === 'gifticon' ? 'image/png' : kind === 'giftvideo' ? 'video/mp4' : 'video/webm', size: 100 }, alice.session), 403);
    }
    // Sizes and types of the kinds.
    await refused(call('POST', '/api/media/upload-url', { kind: 'gifticon', contentType: 'image/jpeg', size: 100 }, admin.session), 400, /türü/);
    // An icon up to 10 MB (the server makes a big one smaller for phones).
    await refused(call('POST', '/api/media/upload-url', { kind: 'gifticon', contentType: 'image/png', size: 10 * 1024 * 1024 + 1 }, admin.session), 400, /10 MB/);
    await ok(call('POST', '/api/media/upload-url', { kind: 'gifticon', contentType: 'image/png', size: 9 * 1024 * 1024 }, admin.session), '9 MB ikon');
    // A video source up to 500 MB (a ProRes 4444 .mov is big); an SVGA up to 350 MB (read whole when converted).
    await refused(call('POST', '/api/media/upload-url', { kind: 'giftsource', contentType: 'video/webm', size: 501 * 1024 * 1024 }, admin.session), 400, /^Dosya en fazla 500 MB olabilir \(bu 501 MB\)$/);
    await ok(call('POST', '/api/media/upload-url', { kind: 'giftsource', contentType: 'video/quicktime', size: Math.round(107.3 * 1024 * 1024) }, admin.session), '107 MB MOV');
    await ok(call('POST', '/api/media/upload-url', { kind: 'giftsource', contentType: 'application/x-svga', size: Math.round(107.3 * 1024 * 1024) }, admin.session), '107 MB SVGA');
    await ok(call('POST', '/api/media/upload-url', { kind: 'giftsource', contentType: 'application/x-svga', size: Math.round(261.3 * 1024 * 1024) }, admin.session), '261 MB SVGA');
    await refused(call('POST', '/api/media/upload-url', { kind: 'giftsource', contentType: 'application/x-svga', size: 351 * 1024 * 1024 }, admin.session), 400, /^Dosya en fazla 350 MB olabilir \(bu 351 MB\)$/);
    const p = await panel();
    assert.deepEqual(p.gifts, []);
    assert.equal(p.storage, true);
    assert.equal(p.limits.priceMax, 1_000_000);
  });

  test('eklenen hediye herkesin kataloğunda: ikon, fiyat, raf; sürüm artar; eski uygulamanın süzgeci atlar', async () => {
    const before = await catalog();
    const config0 = await ok(call('GET', '/api/config'));
    const g = await newGift({ name: 'Ay Işığı', price: 2500, emoji: '🌙' });
    assert.match(g.id, /^a\d+$/);
    assert.equal(g.enabled, true);
    assert.ok(g.icon.startsWith(`${h.base}/api/media/f/gifticon/${admin.user.id}/`), g.icon);
    const c = await catalog();
    assert.ok(c.v > before.v, 'katalog sürümü arttı');
    assert.equal((await ok(call('GET', '/api/config'))).v, c.v, '/api/config aynı sürümü söyler');
    assert.ok(c.v > config0.v);
    // First in the list, the compiled ones after it, unchanged.
    assert.deepEqual(c.gifts[0], { id: g.id, name: 'Ay Işığı', price: 2500, cat: 'hot', minSvip: 0, emoji: '🌙', icon: `${g.icon}?w=320`, custom: true });
    assert.deepEqual(c.gifts.slice(1), before.gifts);
    // Phones load a small WebP of it; asked again it is the same one; any other width is the file itself.
    const small = await fetch(c.gifts[0].icon);
    assert.equal(small.status, 200);
    assert.equal(small.headers.get('content-type'), 'image/webp');
    const bytes = Buffer.from(await small.arrayBuffer());
    const size = imageInfo(bytes);
    assert.ok(Math.max(size.width, size.height) <= 320 && size.alpha, JSON.stringify(size));
    assert.deepEqual(Buffer.from(await (await fetch(c.gifts[0].icon)).arrayBuffer()), bytes);
    assert.equal((await fetch(`${g.icon}?w=99`)).headers.get('content-type'), 'image/png');
    // The icon opens at this server; the database keeps the storage's address.
    const icon = await fetch(g.icon);
    assert.equal(icon.status, 200);
    assert.equal(icon.headers.get('content-type'), 'image/png');
    const kept = (await q('SELECT icon_url FROM custom_gifts WHERE id = $1', [g.id])).rows[0].icon_url;
    assert.ok(kept.startsWith(`${CDN}/gifticon/`));
    // What an older app does with the list (lib/live/catalog-live idList, visibleGifts): every id is well formed, so
    // the list is used, and the new id is simply not among its compiled gifts.
    assert.ok(c.gifts.every((x) => /^[A-Za-z0-9_-]{1,32}$/.test(x.id)));
  });

  test('büyük ikon (10 MB, 4096 piksele kadar) telefonlar için küçültülür: en çok 1024 piksel ve 1 MB, saydam; yüklenen silinir', async () => {
    await freshAdmin();
    // Plain: 2048 px, shrunk to 1024 px.
    const plain = await upload(admin, 'gifticon', png(2048, 2048), 'image/png');
    const g1 = (await ok(call('POST', '/api/admin/gifts', { name: 'İri İkon', price: 10, cat: 'hot', icon: plain }, admin.session), 'büyük ikon')).gift;
    assert.notEqual(g1.icon, plain, 'yerine küçüğü');
    const kept1 = stored.get(keyOfUrl(g1.icon)).body;
    const info1 = imageInfo(kept1);
    assert.deepEqual([info1.width, info1.height, info1.alpha], [1024, 1024, true]);
    assert.ok(kept1.length <= 1024 * 1024);
    // Detailed (noise): 1024 px but 4 MB, shrunk until it is at most 1 MB.
    const noisy = await upload(admin, 'gifticon', noisyPng(1024), 'image/png');
    assert.ok(stored.get(keyOfUrl(noisy)).body.length > 3 * 1024 * 1024);
    const g2 = (await ok(call('POST', '/api/admin/gifts/update', { id: g1.id, icon: noisy }, admin.session), 'ayrıntılı ikon')).gift;
    const kept2 = stored.get(keyOfUrl(g2.icon)).body;
    const info2 = imageInfo(kept2);
    assert.ok(kept2.length <= 1024 * 1024 && info2.width < 1024 && info2.width === info2.height && info2.alpha, `${kept2.length} B, ${info2.width} px`);
    // An app's own gift too.
    const forApp = await upload(admin, 'gifticon', png(2048, 2048), 'image/png');
    const app = (await ok(call('POST', '/api/admin/gifts/update', { id: 'g6', icon: forApp }, admin.session), 'uygulama hediyesine büyük ikon')).gift;
    assert.equal(imageInfo(stored.get(keyOfUrl(app.icon)).body).width, 1024);
    await ok(call('POST', '/api/admin/gifts/reset', { id: 'g6', fields: ['icon'] }, admin.session), 'ikonu geri al');
    // A small one is kept as it came; the uploads that were replaced are gone.
    const small = await upload(admin, 'gifticon', png(256, 256), 'image/png');
    const g3 = (await ok(call('POST', '/api/admin/gifts', { name: 'Ufak İkon', price: 10, cat: 'hot', icon: small }, admin.session), 'küçük ikon')).gift;
    assert.equal(g3.icon, small);
    await sleep(300);
    for (const u of [plain, noisy, forApp]) assert.ok(!stored.has(keyOfUrl(u)), `yüklenen silindi: ${keyOfUrl(u)}`);
    // Over 4096 px or 10 MB: refused.
    const huge = await upload(admin, 'gifticon', png(4100, 4100), 'image/png');
    await refused(call('POST', '/api/admin/gifts', { name: 'Dev İkon', price: 10, cat: 'hot', icon: huge }, admin.session), 400, /128–4096 piksel olmalı \(bu 4100 × 4100\)/);
    await refused(call('POST', '/api/media/upload-url', { kind: 'gifticon', contentType: 'image/png', size: 11 * 1024 * 1024 }, admin.session), 400, /^Dosya en fazla 10 MB olabilir \(bu 11 MB\)$/);
  });

  test('ikon kuralları: saydam, kare, 128–4096 piksel, PNG/WebP; ad, fiyat, raf, VIP', async () => {
    const opaque = await upload(admin, 'gifticon', png(256, 256, { alpha: false }), 'image/png');
    await refused(call('POST', '/api/admin/gifts', { name: 'Opak', price: 10, cat: 'hot', icon: opaque }, admin.session), 400, /saydam/);
    const small = await upload(admin, 'gifticon', png(64, 64), 'image/png');
    await refused(call('POST', '/api/admin/gifts', { name: 'Küçük', price: 10, cat: 'hot', icon: small }, admin.session), 400, /128–4096/);
    const wide = await upload(admin, 'gifticon', png(512, 256), 'image/png');
    await refused(call('POST', '/api/admin/gifts', { name: 'Geniş', price: 10, cat: 'hot', icon: wide }, admin.session), 400, /kare/);
    const notPng = await upload(admin, 'gifticon', Buffer.from('bu bir resim değil'), 'image/png');
    await refused(call('POST', '/api/admin/gifts', { name: 'Bozuk', price: 10, cat: 'hot', icon: notPng }, admin.session), 400, /PNG ya da WebP/);
    const icon = await upload(admin, 'gifticon', png(256, 256), 'image/png');
    await refused(call('POST', '/api/admin/gifts', { name: 'İkonsuz', price: 10, cat: 'hot' }, admin.session), 400, /İkon/);
    await refused(call('POST', '/api/admin/gifts', { name: 'Gül', price: 10, cat: 'hot', icon }, admin.session), 409, /uygulamadaki/);
    await refused(call('POST', '/api/admin/gifts', { name: 'ay ışığı', price: 10, cat: 'hot', icon }, admin.session), 409, /zaten var/);
    // Since 4 Dec 2026 price 0 is a free gift; below 0 is still refused.
    await refused(call('POST', '/api/admin/gifts', { name: 'Eksi', price: -1, cat: 'hot', icon }, admin.session), 400, /Fiyat/);
    await refused(call('POST', '/api/admin/gifts', { name: 'Pahalı', price: 1_000_001, cat: 'hot', icon }, admin.session), 400, /Fiyat/);
    await refused(call('POST', '/api/admin/gifts', { name: 'Rafsız', price: 10, cat: 'yok', icon }, admin.session), 400, /kategorisini seçin/);
    await refused(call('POST', '/api/admin/gifts', { name: 'Özel', price: 10, cat: 'privilege', minSvip: 11, icon }, admin.session), 400, /VIP/);
    await refused(call('POST', '/api/admin/gifts', { name: 'Harfli', price: 10, cat: 'hot', emoji: 'abc', icon }, admin.session), 400, /Emoji/);
    // An icon that isn't a gift icon (someone's avatar) is never taken.
    const avatar = await upload(alice, 'avatar', png(256, 256), 'image/png');
    await refused(call('POST', '/api/admin/gifts', { name: 'Avatar', price: 10, cat: 'hot', icon: avatar }, admin.session), 400, /İkon/);
  });

  test('gönderim sunucunun fiyatıyla; fiyat ve kapatma anında geçer', async () => {
    const g = await newGift({ price: 1200 });
    const coins0 = (await ok(call('GET', '/api/me', null, alice.session))).user.coins;
    const diamonds0 = (await ok(call('GET', '/api/me', null, bob.session))).user.diamonds;
    const r = await ok(send(g.id, 5), 'gönder');
    assert.equal(r.total, 6000);
    assert.equal(r.user.coins, coins0 - 6000);
    assert.equal((await ok(call('GET', '/api/me', null, bob.session))).user.diamonds, diamonds0 + 6000);
    const ev = (await q('SELECT gift_id, count, unit_price, total FROM gift_events WHERE sender = $1 ORDER BY id DESC LIMIT 1', [alice.user.id])).rows[0];
    assert.deepEqual({ ...ev, unit_price: Number(ev.unit_price), total: Number(ev.total) }, { gift_id: g.id, count: 5, unit_price: 1200, total: 6000 });
    // A new price is the price from now on.
    await ok(call('POST', '/api/admin/gifts/update', { id: g.id, price: 2000 }, admin.session), 'fiyat');
    assert.equal((await catalog()).gifts.find((x) => x.id === g.id).price, 2000);
    assert.equal((await ok(send(g.id), 'gönder')).total, 2000);
    // Taken off: not listed, not sent; back on: both again.
    await ok(call('POST', '/api/admin/gifts/update', { id: g.id, enabled: false }, admin.session), 'kapat');
    assert.ok(!(await catalog()).gifts.some((x) => x.id === g.id));
    await refused(send(g.id), 400, /artık yok/);
    assert.equal((await panel()).gifts.find((x) => x.id === g.id).enabled, false, 'panelde kalır');
    await ok(call('POST', '/api/admin/gifts/update', { id: g.id, enabled: true }, admin.session), 'aç');
    assert.ok((await catalog()).gifts.some((x) => x.id === g.id));
    assert.equal((await ok(send(g.id), 'gönder')).total, 2000);
    // How often it went, for the panel.
    assert.deepEqual((await panel()).gifts.find((x) => x.id === g.id).sent, { count: 7, coins: 10_000 });
    // The receiver's Vitrin counts it.
    const show = await ok(call('GET', `/api/user/showcase?id=${bob.user.id}`, null, alice.session), 'vitrin');
    assert.equal(show.gifts.find((x) => x.id === g.id)?.count, 7);
  });

  test('Özel raf VIP ister; raf değişince hediye o rafın başına geçer; sıra panelden', async () => {
    const vip = await newGift({ cat: 'privilege', minSvip: 3 });
    assert.equal(vip.minSvip, 3);
    await refused(send(vip.id), 403, /VIP 3/);
    const a = await newGift({ cat: 'couple' });
    const b = await newGift({ cat: 'couple' });
    const couple = () => catalog().then((c) => c.gifts.filter((x) => x.custom && x.cat === 'couple').map((x) => x.id));
    assert.deepEqual(await couple(), [b.id, a.id], 'yeni eklenen rafın başında');
    await ok(call('POST', '/api/admin/gifts/order', { ids: [a.id, b.id] }, admin.session), 'sırala');
    assert.deepEqual(await couple(), [a.id, b.id]);
    // To another shelf: first there; the VIP level only matters on Özel.
    await ok(call('POST', '/api/admin/gifts/update', { id: vip.id, cat: 'couple' }, admin.session), 'raf değiştir');
    assert.deepEqual(await couple(), [vip.id, a.id, b.id]);
    assert.equal((await catalog()).gifts.find((x) => x.id === vip.id).minSvip, 0);
    await refused(call('POST', '/api/admin/gifts/order', { ids: [a.id, a.id] }, admin.session), 400);
    await refused(call('POST', '/api/admin/gifts/order', { ids: [a.id, 'a999999'] }, admin.session), 404);
  });

  test('hazır yığılmış video: denetlenir, FX listesine girer, bu sunucudan iner', { skip: NO_FFMPEG }, async () => {
    await freshAdmin();
    const g = await newGift();
    const url = await upload(admin, 'giftvideo', fs.readFileSync(files.stacked), 'video/mp4');
    const saved = (await ok(call('POST', '/api/admin/gifts/update', { id: g.id, video: { url, kind: 'stacked' } }, admin.session), 'video')).gift;
    assert.equal(saved.video.bytes, fs.statSync(files.stacked).size);
    assert.ok(saved.video.ms >= 1500 && saved.video.ms <= 2500, `${saved.video.ms} ms`);
    const fx = (await catalog()).fx.find((x) => x.kind === 'gift' && x.id === g.id);
    assert.match(fx.url, new RegExp(`^/api/fx/g/${g.id}\\.mp4\\?v=[0-9a-f]{12}$`));
    assert.equal(fx.bytes, saved.video.bytes);
    // An older app's filter (lib/fx-videos-core URL_OF before this change) refuses the address: it never downloads it.
    assert.doesNotMatch(fx.url, /^\/api\/fx\/([a-z0-9-]{1,64})\.mp4\?v=([0-9a-f]{6,64})$/);
    const whole = await fetch(`${h.base}${fx.url}`);
    assert.equal(whole.status, 200);
    assert.equal(whole.headers.get('content-type'), 'video/mp4');
    assert.deepEqual(Buffer.from(await whole.arrayBuffer()), fs.readFileSync(files.stacked));
    const part = await fetch(`${h.base}${fx.url}`, { headers: { range: 'bytes=0-99' } });
    assert.equal(part.status, 206);
    assert.equal((await part.arrayBuffer()).byteLength, 100);
    // What only looks like a stacked video is refused, and the gift keeps its own.
    const plain = await upload(admin, 'giftvideo', fs.readFileSync(files.plain), 'video/mp4');
    await refused(call('POST', '/api/admin/gifts/update', { id: g.id, video: { url: plain, kind: 'stacked' } }, admin.session), 400, /yığılmış/);
    const tall = await upload(admin, 'giftvideo', fs.readFileSync(files.tall), 'video/mp4');
    await refused(call('POST', '/api/admin/gifts/update', { id: g.id, video: { url: tall, kind: 'stacked' } }, admin.session), 400, /alfa maskesi değil/);
    assert.equal((await catalog()).fx.find((x) => x.id === g.id).url, fx.url);
    // Taken off: out of the list, the file goes.
    await ok(call('POST', '/api/admin/gifts/update', { id: g.id, video: null }, admin.session), 'videoyu kaldır');
    assert.ok(!(await catalog()).fx.some((x) => x.id === g.id));
    await sleep(300);
    assert.ok(!stored.has(keyOfUrl(url)), 'eski video depodan silindi');
    assert.equal((await fetch(`${h.base}${fx.url}`)).status, 404);
  });

  test('katman: arka planda oynayan hediye FX listesinde layer back der; varsayılan her şeyin üstü; uygulamanın hediyesinde de, sıfırlanır (21 Aralık)', { skip: NO_FFMPEG }, async () => {
    await freshAdmin();
    const url = await upload(admin, 'giftvideo', fs.readFileSync(files.stacked), 'video/mp4');
    const g = await newGift({ video: { url, kind: 'stacked' }, layer: 'back' });
    assert.equal(g.layer, 'back');
    assert.equal((await catalog()).fx.find((x) => x.id === g.id).layer, 'back');
    // Over everything again: stored as before, the list says nothing (an older app plays it the same way).
    assert.equal((await ok(call('POST', '/api/admin/gifts/update', { id: g.id, layer: 'front' }, admin.session), 'üste al')).gift.layer, 'front');
    assert.equal('layer' in (await catalog()).fx.find((x) => x.id === g.id), false);
    await refused(call('POST', '/api/admin/gifts/update', { id: g.id, layer: 'orta' }, admin.session), 400, /Katman/);
    const plain = await newGift();
    assert.equal(plain.layer, 'front', 'yeni hediye varsayılanı');
    const audit = (await q("SELECT detail FROM audit_events WHERE action = 'gift.update' AND detail->>'gift' = $1 ORDER BY id DESC LIMIT 1", [g.id])).rows;
    assert.equal(audit[0].detail.before.layer, 'back');
    assert.equal(audit[0].detail.after.layer, undefined);
    // An app's own gift: chosen, shown, and given back with Sıfırla.
    const appList = async () => (await ok(call('GET', '/api/admin/gifts?builtin=1', null, admin.session), 'uygulamanın hediyeleri')).gifts;
    const own = (await appList()).find((x) => x.builtin && x.layer === 'front');
    assert.equal((await ok(call('POST', '/api/admin/gifts/update', { id: own.id, layer: 'back' }, admin.session), 'uygulama hediyesi')).gift.layer, 'back');
    assert.ok((await appList()).find((x) => x.id === own.id).changed.includes('layer'));
    await ok(call('POST', '/api/admin/gifts/reset', { id: own.id, fields: ['layer'] }, admin.session), 'sıfırla');
    assert.equal((await appList()).find((x) => x.id === own.id).layer, 'front');
  });

  test('nerede oynasın: alıcının üstünde oynayan hediye FX listesinde at seat der, çarpma anı varsa onunla; varsayılan ekranın ortası; uygulamanın hediyesinde de, sıfırlanır (2 Ocak)', { skip: NO_FFMPEG }, async () => {
    await freshAdmin();
    const url = await upload(admin, 'giftvideo', fs.readFileSync(files.stacked), 'video/mp4');
    const fxOf = async (id) => (await catalog()).fx.find((x) => x.id === id);
    const g = await newGift({ video: { url, kind: 'stacked' }, place: 'seat' });
    assert.deepEqual([g.place, g.hitMs], ['seat', null]);
    assert.deepEqual([(await fxOf(g.id)).at, (await fxOf(g.id)).hit], ['seat', undefined]);
    assert.equal((await ok(call('POST', '/api/admin/gifts/update', { id: g.id, hitMs: 2200 }, admin.session), 'çarpma anı')).gift.hitMs, 2200);
    assert.deepEqual([(await fxOf(g.id)).at, (await fxOf(g.id)).hit], ['seat', 2200]);
    const back = (await ok(call('POST', '/api/admin/gifts/update', { id: g.id, place: 'middle', hitMs: null }, admin.session), 'ortaya al')).gift;
    assert.deepEqual([back.place, back.hitMs], ['middle', null]);
    assert.deepEqual(['at' in (await fxOf(g.id)), 'hit' in (await fxOf(g.id))], [false, false]);
    await refused(call('POST', '/api/admin/gifts/update', { id: g.id, place: 'kenar' }, admin.session), 400, /Oynama yeri/);
    for (const hitMs of [0, -5, 1.5, 60_001, '2200']) await refused(call('POST', '/api/admin/gifts/update', { id: g.id, hitMs }, admin.session), 400, /Çarpma anı/);
    assert.equal((await newGift()).place, 'middle', 'yeni hediye varsayılanı');
    const audit = (await q("SELECT detail FROM audit_events WHERE action = 'gift.update' AND detail->>'gift' = $1 ORDER BY id DESC LIMIT 1", [g.id])).rows;
    assert.deepEqual([audit[0].detail.before.place, audit[0].detail.before.hitMs, audit[0].detail.after.place], ['seat', 2200, undefined]);
    const appList = async () => (await ok(call('GET', '/api/admin/gifts?builtin=1', null, admin.session), 'uygulamanın hediyeleri')).gifts;
    const own = (await appList()).find((x) => x.builtin && x.place === 'middle');
    assert.equal((await ok(call('POST', '/api/admin/gifts/update', { id: own.id, place: 'seat', hitMs: 900 }, admin.session), 'uygulama hediyesi')).gift.place, 'seat');
    assert.ok((await appList()).find((x) => x.id === own.id).changed.includes('place'));
    await ok(call('POST', '/api/admin/gifts/reset', { id: own.id, fields: ['place'] }, admin.session), 'sıfırla');
    const reset = (await appList()).find((x) => x.id === own.id);
    assert.deepEqual([reset.place, reset.hitMs], ['middle', null]);
  });

  test('açılış videosu: yalnız alıcının üstünde oynayan hediyenin listesinde, kendi adresinde; saydam kaynaktan çevrilir; kaldırma, sıfırlama ve silme dosyasını da siler (2 Ocak)', { skip: NO_FFMPEG }, async () => {
    await freshAdmin();
    const stacked = () => upload(admin, 'giftvideo', fs.readFileSync(files.stacked), 'video/mp4');
    const fxOf = async (id) => (await catalog()).fx.find((x) => x.id === id);
    const opening = (body) => call('POST', '/api/admin/gifts/opening', body, admin.session);
    const gone = async (url) => {
      for (let i = 0; i < 50 && stored.has(url.slice(CDN.length + 1)); i++) await sleep(100);
      return !stored.has(url.slice(CDN.length + 1));
    };
    const keyOf = async (id) => (await q('SELECT video_url FROM gift_openings WHERE id = $1', [id])).rows[0].video_url;
    const g = await newGift({ video: { url: await stacked(), kind: 'stacked' }, place: 'seat' });
    assert.deepEqual([g.opening.video, g.opening.job], [null, null]);
    assert.equal('open' in (await fxOf(g.id)), false);
    await refused(call('POST', '/api/admin/gifts/opening', { id: g.id, video: null }, alice.session), 403);
    await refused(opening({ id: g.id }), 400, /Açılış videosu yok/);
    await refused(opening({ id: 'a99999', video: null }), 404);
    const v0 = (await catalog()).v;
    const set = (await ok(opening({ id: g.id, video: { url: await stacked(), kind: 'stacked' } }), 'açılış')).gift;
    const open = (await fxOf(g.id)).open;
    assert.match(open.url, new RegExp(`^/api/fx/o/${g.id}\\.mp4\\?v=[0-9a-f]{12}$`));
    assert.deepEqual(open, { url: set.opening.video.url, bytes: fs.statSync(files.stacked).size, ms: set.opening.video.ms });
    assert.notEqual((await catalog()).v, v0, 'telefonlar listeyi yeniden okur');
    const file = await fetch(`${h.env.PUBLIC_URL}${open.url}`);
    assert.deepEqual([file.status, (await file.arrayBuffer()).byteLength], [200, open.bytes]);
    // In the middle it is kept, not played.
    await ok(call('POST', '/api/admin/gifts/update', { id: g.id, place: 'middle' }, admin.session), 'orta');
    assert.equal('open' in (await fxOf(g.id)), false);
    await ok(call('POST', '/api/admin/gifts/update', { id: g.id, place: 'seat' }, admin.session), 'üstü');
    assert.ok((await fxOf(g.id)).open);
    // A transparent source: the old one plays until the new one is ready.
    const old = await keyOf(g.id);
    const source = await upload(admin, 'giftsource', fs.readFileSync(files.source), 'video/webm');
    assert.equal((await ok(opening({ id: g.id, video: { url: source, kind: 'source' } }), 'kaynak')).gift.opening.job.status, 'processing');
    assert.ok((await fxOf(g.id)).open);
    for (let i = 0; i < 300 && (await q('SELECT job_status FROM gift_openings WHERE id = $1', [g.id])).rows[0].job_status; i++) await sleep(200);
    const made = await keyOf(g.id);
    assert.notEqual(made, old);
    assert.ok(await gone(old), 'eski dosya');
    assert.equal((await q("SELECT count(*)::int AS n FROM audit_events WHERE action = 'gift_opening.video_ready' AND detail->>'gift_opening' = $1", [g.id])).rows[0].n, 1);
    // Off, then again and the gift deleted.
    await ok(opening({ id: g.id, video: null }), 'kaldır');
    assert.ok(await gone(made));
    for (let i = 0; i < 20 && 'open' in (await fxOf(g.id)); i++) await sleep(100);
    assert.equal('open' in (await fxOf(g.id)), false);
    await ok(opening({ id: g.id, video: { url: await stacked(), kind: 'stacked' } }), 'yeniden');
    const last = await keyOf(g.id);
    await ok(call('POST', '/api/admin/gifts/delete', { id: g.id }, admin.session), 'sil');
    assert.ok(await gone(last), 'silinen hediyenin açılışı');
    // One of the app's own, back to the app's values.
    const own = (await ok(call('GET', '/api/admin/gifts?builtin=1', null, admin.session), 'liste')).gifts.find((x) => x.builtin && !x.changed.length);
    const ownSet = (await ok(opening({ id: own.id, video: { url: await stacked(), kind: 'stacked' } }), 'uygulamanınki')).gift;
    assert.ok(ownSet.opening.video);
    assert.equal((await ok(call('POST', '/api/admin/gifts/reset', { id: own.id }, admin.session), 'sıfırla')).gift.opening.video, null);
  });

  test('saydam kaynak sunucuda yığılmış videoya çevrilir; saydamlığı olmayan reddedilir, nasıl göründüğü panelde izlenir', { skip: NO_FFMPEG }, async () => {
    await freshAdmin();
    const g = await newGift();
    const src = await upload(admin, 'giftsource', fs.readFileSync(files.source), 'video/webm');
    const started = (await ok(call('POST', '/api/admin/gifts/update', { id: g.id, video: { url: src, kind: 'source' } }, admin.session), 'kaynak')).gift;
    assert.equal(started.video, null);
    const done = await settled(g.id);
    assert.equal(done.job, null, JSON.stringify(done.job));
    assert.ok(done.video.bytes > 0);
    assert.ok(done.video.ms >= 1500 && done.video.ms <= 2500, `${done.video.ms} ms`);
    const fx = (await catalog()).fx.find((x) => x.id === g.id);
    assert.equal(fx.url, done.video.url);
    const clip = Buffer.from(await (await fetch(`${h.base}${fx.url}`)).arrayBuffer());
    assert.equal(clip.length, done.video.bytes);
    const probed = spawnSync(process.env.FFPROBE || 'ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name,width,height', '-of', 'csv=p=0', '-'], { input: clip });
    assert.equal(String(probed.stdout).trim(), 'h264,540,1920');
    // The source goes in the background (media.mjs removeFiles), after the row is ready.
    for (let i = 0; i < 50 && stored.has(keyOfUrl(src)); i++) await sleep(100);
    assert.ok(!stored.has(keyOfUrl(src)), 'kaynak çevrildikten sonra silindi');
    assert.ok((await q("SELECT 1 FROM audit_events WHERE action = 'gift.video_ready' AND detail->>'gift' = $1", [g.id])).rowCount);

    // No transparency: the server can't remove a background; the gift keeps the video it has. What it would look like
    // is kept for the panel (Önizle): the same stacked MP4, its mask white all over (the whole frame shows).
    const opaque = await upload(admin, 'giftsource', fs.readFileSync(files.opaque), 'video/webm');
    await ok(call('POST', '/api/admin/gifts/update', { id: g.id, video: { url: opaque, kind: 'source' } }, admin.session), 'opak kaynak');
    const failed = await settled(g.id);
    assert.equal(failed.job.status, 'failed');
    assert.match(failed.job.error, /saydamlık \(alfa kanalı\) yok/);
    assert.match(failed.job.error, /ProRes 4444 \+ Alpha/);
    assert.match(failed.job.error, /"Arka planlı tam ekran"/);
    assert.equal(failed.video.url, done.video.url, 'eski video yerinde');
    const previewKey = keyOfUrl(failed.job.preview);
    assert.match(previewKey, new RegExp(`^giftvideo/.+/${g.id}-onizleme-.+\\.mp4$`));
    const preview = stored.get(previewKey)?.body;
    assert.ok(preview?.length > 0, 'önizleme depoda');
    const probedPreview = spawnSync(process.env.FFPROBE || 'ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name,width,height', '-of', 'csv=p=0', '-'], { input: preview });
    assert.equal(String(probedPreview.stdout).trim(), 'h264,540,1920');
    const mask = spawnSync(FFMPEG, ['-v', 'error', '-i', 'pipe:0', '-vf', 'crop=iw:ih/2:0:ih/2,format=gray', '-frames:v', '1', '-f', 'rawvideo', 'pipe:1'], { input: preview, maxBuffer: 1 << 24 }).stdout;
    assert.ok(mask.length > 0 && Math.min(...mask.subarray(0, 50_000)) > 200, 'maske her yerde beyaz: her yer görünür');
    assert.equal((await q("SELECT detail->>'preview' AS p FROM audit_events WHERE action = 'gift.video_failed' AND detail->>'gift' = $1 ORDER BY id DESC LIMIT 1", [g.id])).rows[0].p, 'true');
    await sleep(300);
    assert.ok(!stored.has(keyOfUrl(opaque)));

    // An alpha channel that is nowhere transparent: the same, with its own sentence; the earlier preview goes.
    const opaqueAlpha = await upload(admin, 'giftsource', fs.readFileSync(files.opaqueAlpha), 'video/webm');
    await ok(call('POST', '/api/admin/gifts/update', { id: g.id, video: { url: opaqueAlpha, kind: 'source' } }, admin.session), 'alfası opak kaynak');
    await sleep(300);
    assert.ok(!stored.has(previewKey), 'yeni video başlarken eski önizleme silindi');
    const failedAgain = await settled(g.id);
    assert.equal(failedAgain.job.status, 'failed');
    assert.match(failedAgain.job.error, /hiçbir yeri saydam değil/);
    const previewKey2 = keyOfUrl(failedAgain.job.preview);
    assert.ok(stored.has(previewKey2));
    assert.notEqual(previewKey2, previewKey);

    // Full screen with its background, asked for: the same video is taken, its mask white all over.
    const scene = await upload(admin, 'giftsource', fs.readFileSync(files.opaque), 'video/webm');
    await refused(call('POST', '/api/admin/gifts/update', { id: g.id, video: { url: scene, kind: 'source', opaque: 'evet' } }, admin.session), 400, /Arka planlı tam ekran/);
    await ok(call('POST', '/api/admin/gifts/update', { id: g.id, video: { url: scene, kind: 'source', opaque: true } }, admin.session), 'arka planlı tam ekran');
    const full = await settled(g.id);
    assert.equal(full.job, null, JSON.stringify(full.job));
    assert.ok(full.video.bytes > 0);
    const fullClip = Buffer.from(await (await fetch(`${h.base}${full.video.url}`)).arrayBuffer());
    const fullMask = spawnSync(FFMPEG, ['-v', 'error', '-i', 'pipe:0', '-vf', 'crop=iw:ih/2:0:ih/2,format=gray', '-frames:v', '1', '-f', 'rawvideo', 'pipe:1'], { input: fullClip, maxBuffer: 1 << 24 }).stdout;
    assert.ok(Math.min(...fullMask.subarray(0, 50_000)) > 200, 'her yer görünür');
    assert.ok(!stored.has(previewKey2), 'reddedilenin önizlemesi yeni videoyla gitti');
    // A ready stacked MP4 with nowhere transparent: refused, unless asked for full screen with its background.
    const opaqueStacked = path.join(dir, 'opak-yigilmis.mp4');
    ff(convertArgs(files.opaque, opaqueStacked, 'vp9').slice(4));
    const ready = await upload(admin, 'giftvideo', fs.readFileSync(opaqueStacked), 'video/mp4');
    await refused(call('POST', '/api/admin/gifts/update', { id: g.id, video: { url: ready, kind: 'stacked' } }, admin.session), 400, /hiçbir yeri saydam değil/);
    await ok(call('POST', '/api/admin/gifts/update', { id: g.id, video: { url: ready, kind: 'stacked', opaque: true } }, admin.session), 'hazır arka planlı');

    // A good video afterwards: ready, and the preview of the refusal goes with it.
    const good = await upload(admin, 'giftsource', fs.readFileSync(files.source), 'video/webm');
    await ok(call('POST', '/api/admin/gifts/update', { id: g.id, video: { url: good, kind: 'source' } }, admin.session), 'iyi kaynak');
    const goodDone = await settled(g.id);
    assert.equal(goodDone.job, null);
    await sleep(300);
    assert.ok(!stored.has(previewKey2), 'önizleme silindi');
    assert.equal((await q('SELECT job_preview FROM custom_gifts WHERE id = $1', [g.id])).rows[0].job_preview, null);
  });

  test('çerçeve için SVGA: durağan PNG ve hareketli WebP olur, çerçeve onlarla kaydedilir, SVGA silinir', { skip: NO_SVGA }, async () => {
    await freshAdmin();
    const src = await upload(admin, 'giftsource', svga(30), 'application/x-svga');
    const out = await ok(call('POST', '/api/admin/shop/frame-svga', { source: src }, admin.session), 'svga çerçeve');
    const still = imageInfo(stored.get(keyOfUrl(out.art)).body);
    const motion = imageInfo(stored.get(keyOfUrl(out.motion)).body);
    assert.deepEqual([still.type, still.alpha, still.animated], ['png', true, false]);
    assert.deepEqual([motion.type, motion.alpha, motion.animated], ['webp', true, true]);
    assert.equal(motion.width, motion.height);
    assert.ok(out.bytes <= 3 * 1024 * 1024);
    // The file goes in the background, after the answer.
    for (let i = 0; i < 50 && stored.has(keyOfUrl(src)); i++) await sleep(100);
    assert.ok(!stored.has(keyOfUrl(src)), 'SVGA çevrildikten sonra silindi');
    const saved = await ok(call('POST', '/api/admin/shop', { kind: 'frame', name: `SVGA ${Date.now() % 100000}`, price: 100, days: 7, art: out.art, motion: out.motion, hole: 0.25 }, admin.session), 'çerçeve');
    assert.equal(saved.item.art.motion.url, out.motion);
    // Not an SVGA, and someone who isn't an admin: refused.
    await refused(call('POST', '/api/admin/shop/frame-svga', { source: out.art }, admin.session), 400, /SVGA dosyasını önce yükle/);
    const user = await h.signUp('Üye');
    await refused(call('POST', '/api/admin/shop/frame-svga', { source: src }, user.session), 403);
  });

  test('oda roketi: seviyenin SVGA videosu çevrilir, telefonlara listelenir, kaldırılınca gider', { skip: NO_SVGA }, async () => {
    await freshAdmin();
    const src = await upload(admin, 'giftsource', svga(30), 'application/x-svga');
    await ok(call('POST', '/api/admin/rocket/video', { level: 3, video: { kind: 'source', url: src } }, admin.session), 'roket videosu');
    let row;
    for (let i = 0; i < 300 && !row?.video; i++) {
      await sleep(100);
      row = (await ok(call('GET', '/api/admin/rocket', null, admin.session))).videos[2];
      assert.notEqual(row.job?.status, 'failed', row.job?.error);
    }
    assert.ok(row.video, 'video hazır');
    // The source goes in the background (media.mjs removeFiles), after the row is ready.
    for (let i = 0; i < 50 && stored.has(keyOfUrl(src)); i++) await sleep(100);
    assert.ok(!stored.has(keyOfUrl(src)), 'SVGA çevrildikten sonra silindi');
    const fx = (await ok(call('GET', '/api/catalog?gifts=2&family=1'))).fx.find((x) => x.id === 'rocket-3');
    assert.equal(fx.kind, 'entry');
    assert.match(fx.url, /^\/api\/fx\/r\/rocket-3\.mp4\?v=[0-9a-f]{12}$/);
    assert.equal((await fetch(`${h.base}${fx.url}`)).status, 200);
    await ok(call('POST', '/api/admin/rocket/video', { level: 3, video: null }, admin.session), 'kaldır');
    assert.equal((await ok(call('GET', '/api/catalog?gifts=2&family=1'))).fx.some((x) => x.id === 'rocket-3'), false);
    assert.equal((await fetch(`${h.base}${fx.url}`)).status, 404);
  });

  test('SVGA sunucuda videoya çevrilir; boyutu seçilir; bozuk zip ve 15 saniyeden uzunu reddedilir', { skip: NO_SVGA }, async () => {
    await freshAdmin();
    const g = await newGift();
    assert.equal((await panel()).svga, true);
    const src = await upload(admin, 'giftsource', svga(30), 'application/x-svga');
    assert.ok(src.endsWith('.svga'), src);
    // The size only for an SVGA, one of the panel's four.
    await refused(call('POST', '/api/admin/gifts/update', { id: g.id, video: { url: src, kind: 'source', fill: 0.5 } }, admin.session), 400, /Boyut/);
    await ok(call('POST', '/api/admin/gifts/update', { id: g.id, video: { url: src, kind: 'source', fill: 0.8 } }, admin.session), 'svga');
    assert.equal(Number((await q('SELECT job_fill FROM custom_gifts WHERE id = $1', [g.id])).rows[0].job_fill), 0.8);
    const done = await settled(g.id, 120_000);
    assert.equal(done.job, null, JSON.stringify(done.job));
    assert.ok(done.video.ms >= 1400 && done.video.ms <= 1600, `${done.video.ms} ms`);
    const clip = Buffer.from(await (await fetch(`${h.base}${done.video.url}`)).arrayBuffer());
    const probed = spawnSync(process.env.FFPROBE || 'ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name,width,height', '-of', 'csv=p=0', '-'], { input: clip });
    assert.equal(String(probed.stdout).trim(), 'h264,540,1920');
    // The source goes in the background (media.mjs removeFiles), after the row is ready.
    for (let i = 0; i < 50 && stored.has(keyOfUrl(src)); i++) await sleep(100);
    assert.ok(!stored.has(keyOfUrl(src)), 'SVGA çevrildikten sonra silindi');
    const webm = await upload(admin, 'giftsource', fs.readFileSync(files.source), 'video/webm');
    await refused(call('POST', '/api/admin/gifts/update', { id: g.id, video: { url: webm, kind: 'source', fill: 0.8 } }, admin.session), 400, /yalnız SVGA/);

    assert.equal(done.videoNote, null);

    // A broken zip (SVGA 1.x is one) and one longer than 15 s: refused with the reason; the video in effect stays.
    for (const [body, re] of [
      [Buffer.concat([Buffer.from('PK\u0003\u0004'), Buffer.alloc(64)]), /^SVGA okunamadı/],
      [svga(20 * 16), /15 saniye/],
    ]) {
      const bad = await upload(admin, 'giftsource', body, 'application/x-svga');
      await ok(call('POST', '/api/admin/gifts/update', { id: g.id, video: { url: bad, kind: 'source' } }, admin.session), 'kötü svga');
      const failed = await settled(g.id, 60_000);
      assert.equal(failed.job?.status, 'failed');
      assert.match(failed.job.error, re);
      assert.equal(failed.video.url, done.video.url);
    }
  });

  test('çizilemeyen parçası olan SVGA çevrilir ve panele not düşer; not yeni videoyla ya da video kalkınca gider', { skip: NO_SVGA }, async () => {
    await freshAdmin();
    const g = await newGift();
    const put = async (body) => {
      const url = await upload(admin, 'giftsource', body, 'application/x-svga');
      await ok(call('POST', '/api/admin/gifts/update', { id: g.id, video: { url, kind: 'source' } }, admin.session), 'svga');
      return settled(g.id, 120_000);
    };
    const partly = await put(svga(30, LOST));
    assert.equal(partly.job, null, JSON.stringify(partly.job));
    assert.ok(partly.video);
    assert.equal(partly.videoNote, NOTE);
    // Phones don't get it.
    assert.ok(!JSON.stringify(await catalog()).includes('çizilemedi'));
    assert.equal((await put(svga(30))).videoNote, null);
    assert.equal((await put(svga(30, LOST))).videoNote, NOTE);
    await ok(call('POST', '/api/admin/gifts/update', { id: g.id, video: null }, admin.session), 'video kalktı');
    assert.equal((await panel()).gifts.find((x) => x.id === g.id).videoNote, null);
    // A frame's SVGA answers at once, the note with it.
    const frame = async (body) => ok(call('POST', '/api/admin/shop/frame-svga', { source: await upload(admin, 'giftsource', body, 'application/x-svga') }, admin.session), 'çerçeve');
    assert.equal((await frame(svga(30, LOST))).note, NOTE);
    assert.equal((await frame(svga(30))).note, null);
  });

  test('eski varsayılan boyutta (%60) çevrilmiş video bir kez tam ekrana büyür; başka boyuttakine ve değişmişine dokunulmaz', { skip: NO_SVGA }, async () => {
    /** The share of the 540 × 960 frame the video at `url` (this server's) ever shows. */
    const shown = async (url) => {
      const file = path.join(dir, `olc-${crypto.randomBytes(4).toString('hex')}.mp4`);
      fs.writeFileSync(file, Buffer.from(await (await fetch(`${h.base}${url}`)).arrayBuffer()));
      const box = await visibleBox(file, 540, 960);
      return { w: box.w / 540, h: box.h / 960 };
    };
    const row = async (id) => (await q('SELECT video_url, video_enlarge FROM custom_gifts WHERE id = $1', [id])).rows[0];
    await freshAdmin();
    // Made as before Tam ekran was the default: the SVGA's visible part 60 % of the width.
    const g = await newGift();
    const src = await upload(admin, 'giftsource', svga(30), 'application/x-svga');
    await ok(call('POST', '/api/admin/gifts/update', { id: g.id, video: { url: src, kind: 'source', fill: 0.6 } }, admin.session), 'svga %60');
    const small = await settled(g.id, 120_000);
    assert.equal(small.job, null, JSON.stringify(small.job));
    const was = await shown(small.video.url);
    assert.ok(Math.abs(was.w - 0.6) < 0.03, `önce ${JSON.stringify(was)}`);
    // The database keeps S3_PUBLIC_URL/<key>.
    const keyIn = (url) => url.slice(CDN.length + 1);
    const oldFile = keyIn((await row(g.id)).video_url);
    assert.ok(stored.has(oldFile));
    // Not that size: a ready stacked MP4 (the box moving across most of the frame).
    const other = await newGift();
    const ready = await upload(admin, 'giftvideo', fs.readFileSync(files.stacked), 'video/mp4');
    await ok(call('POST', '/api/admin/gifts/update', { id: other.id, video: { url: ready, kind: 'stacked' } }, admin.session), 'hazır video');
    const otherUrl = (await settled(other.id)).video.url;
    // A mark naming a video replaced since: it just goes.
    const third = await newGift();
    const thirdVideo = await upload(admin, 'giftsource', svga(30), 'application/x-svga');
    await ok(call('POST', '/api/admin/gifts/update', { id: third.id, video: { url: thirdVideo, kind: 'source', fill: 0.6 } }, admin.session), 'üçüncü');
    const thirdUrl = (await settled(third.id, 120_000)).video.url;

    // As migration 074 marks the videos there at the time.
    await q('UPDATE custom_gifts SET video_enlarge = video_url WHERE id = ANY($1)', [[g.id, other.id]]);
    await q("UPDATE custom_gifts SET video_enlarge = 'https://eski.example/giftvideo/x/y.mp4' WHERE id = $1", [third.id]);
    const end = Date.now() + 60_000;
    let big;
    while (!(big = (await panel()).gifts.find((x) => x.id === g.id && x.video.url !== small.video.url)) && Date.now() < end) await sleep(200);
    assert.ok(big, 'büyütüldü');
    const now = await shown(big.video.url);
    assert.ok(now.w > 0.95 && now.h <= 1, `sonra ${JSON.stringify(now)}`);
    assert.ok(Math.abs(big.video.ms - small.video.ms) <= 100, `${small.video.ms} → ${big.video.ms} ms`);
    assert.ok(big.video.bytes > 0 && big.video.bytes <= 12 * 1024 * 1024);
    // The phones get the new one (the catalog lists it with a new version); the old file goes; the mark goes.
    assert.ok((await settled(g.id)).video.url === big.video.url);
    assert.ok((await catalog()).fx.some((x) => x.id === g.id && x.url === big.video.url));
    await sleep(300);
    for (const id of [g.id, other.id, third.id]) assert.equal((await row(id)).video_enlarge, null, `${id}: işaret kalmadı`);
    assert.ok(!stored.has(oldFile), 'eski dosya silindi');
    assert.ok(stored.has(keyIn((await row(g.id)).video_url)), 'yenisi depoda');
    const audit = (await q("SELECT detail FROM audit_events WHERE action = 'gift.video_enlarged' AND detail->>'gift' = $1", [g.id])).rows;
    assert.equal(audit.length, 1);
    assert.ok(Math.abs(audit[0].detail.visible[0] - 324) <= 12, JSON.stringify(audit[0].detail));
    // The others as they were.
    assert.equal((await settled(other.id)).video.url, otherUrl);
    assert.equal((await settled(third.id)).video.url, thirdUrl);
    assert.equal((await q("SELECT count(*)::int AS n FROM audit_events WHERE action = 'gift.video_enlarged' AND detail->>'gift' = ANY($1)", [[other.id, third.id]])).rows[0].n, 0);
  });

  test('silinen hediye raflardan ve panelden kalkar, dosyaları gider, geçmişi kalır; her adım denetimde', async () => {
    await freshAdmin();
    const g = await newGift({ price: 300 });
    await ok(send(g.id), 'gönder');
    const icon = keyOfUrl(g.icon);
    assert.ok(stored.has(icon));
    await ok(call('POST', '/api/admin/gifts/delete', { id: g.id }, admin.session), 'sil');
    assert.ok(!(await catalog()).gifts.some((x) => x.id === g.id));
    assert.ok(!(await panel()).gifts.some((x) => x.id === g.id));
    await refused(send(g.id), 400, /artık yok/);
    await refused(call('POST', '/api/admin/gifts/update', { id: g.id, price: 5 }, admin.session), 404);
    await refused(call('POST', '/api/admin/gifts/delete', { id: g.id }, admin.session), 404);
    await sleep(300);
    assert.ok(!stored.has(icon), 'ikon depodan silindi');
    assert.equal((await q('SELECT count(*)::int AS n FROM gift_events WHERE gift_id = $1', [g.id])).rows[0].n, 1, 'gönderim kaydı kalır');
    assert.ok((await q('SELECT deleted_at FROM custom_gifts WHERE id = $1', [g.id])).rows[0].deleted_at);
    // A deleted gift's name is free again.
    await newGift({ name: g.name });
    const log = await q("SELECT action, actor, detail FROM audit_events WHERE action LIKE 'gift.%' AND detail->>'gift' = $1 ORDER BY id", [g.id]);
    assert.deepEqual(log.rows.map((x) => x.action), ['gift.create', 'gift.delete']);
    assert.ok(log.rows.every((x) => x.actor === admin.user.id));
    assert.equal(log.rows[0].detail.after.price, 300);
    assert.equal(log.rows[1].detail.before.name, g.name);
  });
});

// --- An SVGA's header (svgaInfo): read as the file inflates, never held whole -------------------------------
describe('SVGA başlığı', () => {
  let dir;
  before(() => (dir = fs.mkdtempSync(path.join(os.tmpdir(), 'svga-baslik-'))));
  after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let n = 0;
  const info = (body, o) => {
    const file = path.join(dir, `${n++}.svga`);
    fs.writeFileSync(file, body);
    return svgaInfo(file, o);
  };
  const params = Buffer.concat([pb.f32(1, 750), pb.f32(2, 1334), pb.int(3, 30), pb.int(4, 90)]);

  test('boyutu, kare hızı ve kareleri okunur; alanlar açılan parçaların sınırında bölünse de', async () => {
    assert.deepEqual(await info(svga(30)), { w: 200, h: 200, fps: 20, frames: 30, images: 1, sounds: 0, ms: 1500 });
    // 520 000 groups of 13 bytes (two-byte keys and varints, an image, a fixed32) over 26 of the reader's 256 KB chunks:
    // the chunks end at each of the 13 places in a group, inside keys, lengths and bytes. The params in the middle, a
    // fixed64 and a sound at the end.
    const unit = Buffer.concat([pb.int(20, 300), pb.bytes(3, Buffer.from('xy')), pb.f32(9, 1)]);
    assert.equal(unit.length, 13);
    const units = 520_000;
    const many = Buffer.alloc(unit.length * units).fill(unit);
    const half = unit.length * (units / 2);
    const fixed64 = Buffer.concat([varint(10 * 8 + 1), Buffer.alloc(8)]);
    const movie = Buffer.concat([pb.bytes(1, Buffer.from('2.0')), many.subarray(0, half), pb.bytes(2, params), many.subarray(half), fixed64, pb.bytes(5, Buffer.from('ses'))]);
    assert.deepEqual(await info(zlib.deflateSync(movie)), { w: 750, h: 1334, fps: 30, frames: 90, images: units, sounds: 1, ms: 3000 });
    // Bytes after the zlib stream are left alone, as before.
    assert.equal((await info(Buffer.concat([svga(30), crypto.randomBytes(40)]))).frames, 30);
  });

  test('bozuk, kısa ya da uzun SVGA aynı cümlelerle reddedilir', async () => {
    const broken = /^SVGA okunamadı: dosya bozuk ya da SVGA değil$/;
    await assert.rejects(info(Buffer.concat([Buffer.from('PK\u0003\u0004'), Buffer.alloc(64)])), { message: broken });
    const image = pb.bytes(3, Buffer.from('png'));
    for (const body of [
      Buffer.alloc(0),
      Buffer.from('bir SVGA değil'),
      // The zlib stream cut short; a field cut short; a length past the end; wire type 3.
      svga(30).subarray(0, 200),
      zlib.deflateSync(Buffer.concat([pb.bytes(2, params), image]).subarray(0, -2)),
      zlib.deflateSync(Buffer.concat([pb.bytes(2, params), varint(3 * 8 + 2), varint(1000), Buffer.from('png')])),
      zlib.deflateSync(Buffer.concat([pb.bytes(2, params), image, varint(7 * 8 + 3)])),
    ]) {
      await assert.rejects(info(body), { message: broken });
    }
    await assert.rejects(info(zlib.deflateSync(pb.bytes(2, params))), { message: /^SVGA okunamadı: boyutu ya da kareleri eksik$/ });
    await assert.rejects(info(svga(20 * 16)), { message: /^Video en çok 15 saniye olabilir/ });
    await assert.rejects(info(svga(1)), { message: /^Video en az 1 saniye olmalı$/ });
    assert.equal((await info(svga(2), { minMs: 100 })).ms, 100);
  });

  test('512 MB’tan çok açılan reddedilir; okunurken API beklemez', async () => {
    // A few MB that inflate to 520 MB (one image of zeros). It used to be read whole and inflated in one synchronous
    // call: every request waited a second or more, and about a GB more sat in the API.
    const file = path.join(dir, 'buyuk.svga');
    const z = zlib.createDeflate({ level: 1 });
    const written = pipeline(z, fs.createWriteStream(file));
    z.write(Buffer.concat([pb.bytes(1, Buffer.from('2.0')), pb.bytes(2, params), varint(3 * 8 + 2), varint(520 * 1024 * 1024)]));
    const zero = Buffer.alloc(1024 * 1024);
    for (let i = 0; i < 520; i++) if (!z.write(zero)) await once(z, 'drain');
    z.end();
    await written;
    // The longest time no timer could run: between two ticks, or from the last tick to the end (a stall right before
    // the answer comes is seen before any later tick could run).
    let last = performance.now();
    let worst = 0;
    const gap = () => {
      const now = performance.now();
      worst = Math.max(worst, now - last);
      last = now;
    };
    const tick = setInterval(gap, 2);
    try {
      await assert.rejects(svgaInfo(file), { message: /^SVGA okunamadı: dosya bozuk ya da SVGA değil$/ });
      gap();
    } finally {
      clearInterval(tick);
    }
    assert.ok(worst < 250, `okurken olay döngüsü ${Math.round(worst)} ms durdu`);
  });
});
