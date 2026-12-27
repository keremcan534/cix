// What tools/svga-to-fx.py draws of an SVGA: vector shapes, clip paths, mattes and SVGA 1.x, and what it reports as
// not drawn. Small files are built here and their frames read back as pixels; no database.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import zlib from 'node:zlib';

import { svgaInfo, undrawnText } from '../custom-gifts.mjs';

const PYTHON = process.env.PYTHON || 'python3';
const TOOL = path.join(import.meta.dirname, '..', 'tools', 'svga-to-fx.py');
const NO_PY = spawnSync(PYTHON, ['-I', '-c', 'import numpy, PIL']).status === 0 ? false : 'Python, numpy ya da Pillow yok';

const varint = (n) => {
  const out = [];
  for (; n > 127; n = Math.floor(n / 128)) out.push((n % 128) | 0x80);
  return Buffer.from([...out, n]);
};
const len = (f, b) => (b = Buffer.from(b), Buffer.concat([varint(f * 8 + 2), varint(b.length), b]));
const int = (f, n) => Buffer.concat([varint(f * 8), varint(n)]);
const f32 = (f, x) => {
  const b = Buffer.alloc(4);
  b.writeFloatLE(x);
  return Buffer.concat([varint(f * 8 + 5), b]);
};
const floats = (xs) => Buffer.concat(xs.map((x, i) => f32(i + 1, x)));

/** A PNG of one colour. */
function png(w, h, rgba) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(8 + data.length + 4);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(zlib.crc32(body), 8 + data.length);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 6, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), ...Array(w).fill(Buffer.from(rgba))]);
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(Buffer.concat(Array(h).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
}

const RED = [1, 0, 0, 1];
const BLUE = [0, 0, 1, 1];
/** A shape: { d } a path, { rect: [x, y, w, h, r] }, { ellipse: [x, y, rx, ry] } or { keep: true }. */
function shape({ d, rect, ellipse, keep, fill, stroke, width, cap, join, dash, transform }) {
  const style = [fill && len(1, floats(fill)), stroke && len(2, floats(stroke)), width && f32(3, width), cap && int(4, cap), join && int(5, join), dash && Buffer.concat(dash.map((x, i) => f32(7 + i, x)))];
  return Buffer.concat(
    [
      int(1, keep ? 3 : ellipse ? 2 : rect ? 1 : 0),
      d !== undefined && len(2, len(1, d)),
      rect && len(3, floats(rect)),
      ellipse && len(4, floats(ellipse)),
      !keep && len(10, Buffer.concat(style.filter(Boolean))),
      transform && len(11, floats(transform)),
    ].filter(Boolean),
  );
}
const frame = ({ alpha = 1, layout = [0, 0, 100, 100], transform, clip, shapes = [] } = {}) =>
  Buffer.concat([f32(1, alpha), len(2, floats(layout)), transform && len(3, floats(transform)), clip && len(4, clip), ...shapes.map((s) => len(5, shape(s)))].filter(Boolean));
const sprite = (key, frames, matte) => len(4, Buffer.concat([len(1, key), ...frames.map((f) => len(2, frame(f))), ...(matte ? [len(3, matte)] : [])]));
const movie = ({ frames = 1, fps = 20, images = {}, sprites }) =>
  Buffer.concat([len(1, '2.0'), len(2, Buffer.concat([f32(1, 100), f32(2, 100), int(3, fps), int(4, frames)])), ...Object.entries(images).map(([k, v]) => len(3, Buffer.concat([len(1, k), len(2, v)]))), ...sprites]);
const svga = (m) => zlib.deflateSync(movie(m));

/** A zip of `files` (name → bytes), deflated. */
function zip(files) {
  const parts = [];
  const dir = [];
  let at = 0;
  for (const [name, data] of Object.entries(files)) {
    const body = Buffer.from(data);
    const packed = zlib.deflateRawSync(body);
    const h = Buffer.alloc(26);
    h.writeUInt16LE(20, 0);
    h.writeUInt16LE(8, 4);
    h.writeUInt32LE(zlib.crc32(body), 10);
    h.writeUInt32LE(packed.length, 14);
    h.writeUInt32LE(body.length, 18);
    h.writeUInt16LE(name.length, 22);
    const local = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), h, Buffer.from(name), packed]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(at, 10);
    dir.push(Buffer.concat([Buffer.from('PK\x01\x02\x14\x00', 'latin1'), h, tail, Buffer.from(name)]));
    parts.push(local);
    at += local.length;
  }
  const central = Buffer.concat(dir);
  const end = Buffer.alloc(18);
  end.writeUInt16LE(dir.length, 4);
  end.writeUInt16LE(dir.length, 6);
  end.writeUInt32LE(central.length, 8);
  end.writeUInt32LE(at, 12);
  return Buffer.concat([...parts, central, Buffer.from('PK\x05\x06', 'latin1'), end]);
}

const RENDER = `
import importlib.util, json, sys
spec = importlib.util.spec_from_file_location('fx', sys.argv[1]); fx = importlib.util.module_from_spec(spec); spec.loader.exec_module(fx)
m = fx.load_svga(sys.argv[2])
for f in fx.render(m): sys.stdout.buffer.write((f * 255 + 0.5).astype('uint8').tobytes())
sys.stderr.write(json.dumps(m.get('undrawn', {})))
`;

describe('SVGA çizimi', { skip: NO_PY }, () => {
  let dir;
  let n = 0;
  before(() => (dir = fs.mkdtempSync(path.join(os.tmpdir(), 'svga-cizim-'))));
  after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const save = (bytes) => {
    const file = path.join(dir, `${n++}.svga`);
    fs.writeFileSync(file, bytes);
    return file;
  };
  /** Draws the file; `at(x, y, frame)` is a pixel [r, g, b, a], `undrawn` what the tool reports. */
  const draw = (bytes) => {
    const r = spawnSync(PYTHON, ['-I', '-X', 'utf8', '-c', RENDER, TOOL, save(bytes)], { maxBuffer: 1 << 28 });
    assert.equal(r.status, 0, String(r.stderr));
    return { at: (x, y, f = 0) => [...r.stdout.subarray((f * 100 * 100 + y * 100 + x) * 4).subarray(0, 4)], undrawn: JSON.parse(String(r.stderr)) };
  };
  const vector = (shapes, more = {}) => svga({ sprites: [sprite('a.vector', [{ shapes, ...more }])] });
  const near = (got, want, by = 3) => assert.ok(got.every((x, i) => Math.abs(x - want[i]) <= by), `${got} ≠ ${want}`);
  const clear = (p) => assert.equal(p[3], 0, `saydam değil: ${p}`);

  test('dikdörtgen, elips ve yol resimsiz de çizilir', () => {
    const p = draw(vector([{ rect: [10, 10, 20, 20, 0], fill: RED }, { ellipse: [70, 20, 15, 10], fill: BLUE }, { d: 'M10 60h30v30H10z', fill: RED }]));
    near(p.at(20, 20), [255, 0, 0, 255]);
    clear(p.at(9, 20));
    clear(p.at(30, 20));
    near(p.at(70, 20), [0, 0, 255, 255]);
    clear(p.at(57, 12));
    near(p.at(12, 88), [255, 0, 0, 255]);
    clear(p.at(41, 88));
    assert.deepEqual(p.undrawn, {});
  });

  test('yuvarlak köşe, eğri ve yay komutları; bitişik yazılmış yay bayrakları', () => {
    const p = draw(vector([{ rect: [0, 0, 40, 40, 20], fill: RED }, { d: 'M50 50Q75 0 100 50Z', fill: BLUE }, { d: 'M10 75a15 15 0 1130 0a15 15 0 11-30 0z', fill: RED }, { d: 'M60 90C60 60 90 60 90 90S60 90 60 90z', fill: BLUE }]));
    clear(p.at(1, 1));
    near(p.at(20, 20), [255, 0, 0, 255]);
    near(p.at(75, 40), [0, 0, 255, 255]);
    clear(p.at(75, 20));
    near(p.at(25, 75), [255, 0, 0, 255]);
    near(p.at(25, 62), [255, 0, 0, 255]);
    clear(p.at(12, 62));
    near(p.at(75, 75), [0, 0, 255, 255]);
  });

  test('ters yönde çizilen iç çizgi delik açar, aynı yöndeki açmaz', () => {
    const p = draw(vector([{ d: 'M0 0H40V40H0ZM10 10V30H30V10Z', fill: RED }, { d: 'M50 0H90V40H50ZM60 10H80V30H60Z', fill: RED }]));
    clear(p.at(20, 20));
    near(p.at(5, 20), [255, 0, 0, 255]);
    near(p.at(70, 20), [255, 0, 0, 255]);
  });

  test('kenar yumuşak, saydamlık ve dönüşüm uygulanır', () => {
    const p = draw(vector([{ rect: [0, 0, 10.5, 10, 0], fill: RED, transform: [2, 0, 0, 1, 5, 0] }], { alpha: 0.5, transform: [1, 0, 0, 1, 0, 20] }));
    clear(p.at(4, 25));
    near(p.at(10, 25), [255, 0, 0, 128]);
    clear(p.at(27, 25));
    clear(p.at(10, 10));
    const q = draw(vector([{ rect: [10.5, 10, 10, 10, 0], fill: RED }]));
    near(q.at(10, 15), [255, 0, 0, 128]);
  });

  test('çizgi kalınlığı, ucu, köşesi ve kesik çizgi', () => {
    const p = draw(vector([{ d: 'M10 10H60', stroke: RED, width: 6 }, { d: 'M10 30H60', stroke: RED, width: 6, cap: 2 }, { d: 'M10 50H90', stroke: BLUE, width: 4, dash: [10, 10, 0] }, { d: 'M20 95V70H50', stroke: RED, width: 10 }]));
    near(p.at(30, 12), [255, 0, 0, 255]);
    clear(p.at(30, 14));
    clear(p.at(8, 10));
    near(p.at(8, 30), [255, 0, 0, 255]);
    near(p.at(15, 50), [0, 0, 255, 255]);
    clear(p.at(25, 50));
    near(p.at(35, 50), [0, 0, 255, 255]);
    near(p.at(16, 66), [255, 0, 0, 255]);
  });

  test('"öncekiyle aynı" karesi önceki karenin şekillerini çizer', () => {
    const p = draw(svga({ frames: 3, sprites: [sprite('a.vector', [{ shapes: [{ rect: [10, 10, 20, 20, 0], fill: RED }] }, { shapes: [{ keep: true }], transform: [1, 0, 0, 1, 50, 0] }, {}])] }));
    near(p.at(20, 20, 0), [255, 0, 0, 255]);
    near(p.at(70, 20, 1), [255, 0, 0, 255]);
    clear(p.at(20, 20, 1));
    clear(p.at(20, 20, 2));
  });

  const red = png(100, 100, [255, 0, 0, 255]);
  const blue = png(100, 100, [0, 0, 255, 255]);

  test('kesme yolu resmin yalnız içini bırakır ve resimle birlikte taşınır', () => {
    const p = draw(svga({ images: { a: red }, sprites: [sprite('a', [{ clip: 'M10 10H30V30H10Z', transform: [1, 0, 0, 1, 40, 0] }])] }));
    near(p.at(60, 20), [255, 0, 0, 255]);
    clear(p.at(20, 20));
    clear(p.at(85, 20));
    clear(p.at(60, 40));
  });

  test('maske: içerik yalnız maskenin içinde görünür, maskenin kendisi çizilmez', () => {
    const p = draw(svga({ images: { a: red, b: blue, m: png(10, 10, [255, 255, 255, 128]) }, sprites: [sprite('m.matte', [{ layout: [20, 20, 40, 40] }]), sprite('a', [{}], 'm.matte'), sprite('b', [{ layout: [40, 0, 60, 100] }], 'm.matte')] }));
    near(p.at(30, 30), [255, 0, 0, 128]);
    // Two layers under one mask are put together first: the red doesn't show through the blue.
    near(p.at(50, 30), [0, 0, 255, 128]);
    clear(p.at(10, 10));
    clear(p.at(80, 80));
    const v = draw(svga({ images: { a: red }, sprites: [sprite('k.matte', [{ shapes: [{ ellipse: [50, 50, 20, 20], fill: BLUE }] }]), sprite('a', [{}], 'k.matte')] }));
    near(v.at(50, 50), [255, 0, 0, 255]);
    clear(v.at(5, 5));
  });

  test('tam çeyrek dönen resim (dosya sıfırları yazmaz) ve boyu sıfıra inen parça', () => {
    const turn = Buffer.concat([f32(2, 1), f32(3, -1), f32(5, 100)]);
    const flat = Buffer.concat([f32(4, 1)]);
    const put = (m) => len(2, Buffer.concat([f32(1, 1), len(2, floats([0, 0, 100, 20])), len(3, m)]));
    const p = draw(svga({ images: { a: red }, sprites: [len(4, Buffer.concat([len(1, 'a'), put(turn)])), len(4, Buffer.concat([len(1, 'a'), put(flat)]))] }));
    near(p.at(90, 90), [255, 0, 0, 255]);
    clear(p.at(50, 10));
  });

  test('gizli maske içeriği de gizler', () => {
    const p = draw(svga({ images: { a: red }, sprites: [sprite('m.matte', [{ alpha: 0 }]), sprite('a', [{}], 'm.matte')] }));
    clear(p.at(50, 50));
  });

  test('çizilemeyen parçalar sayılır, kalanı çizilir', () => {
    const p = draw(svga({ images: { a: red, bozuk: Buffer.from('resim değil') }, sprites: [sprite('a', [{}], 'yok.matte'), sprite('kayip', [{}]), sprite('bozuk', [{}]), sprite('gizli', [{ alpha: 0 }]), sprite('v.vector', [{ shapes: [{ d: 'M0 0 olmadı', fill: RED }] }])] }));
    near(p.at(50, 50), [255, 0, 0, 255]);
    assert.deepEqual(p.undrawn, { image: 2, matte: 1, path: 1 });
    assert.equal(undrawnText({}), null);
    assert.equal(undrawnText(undefined), null);
    assert.equal(undrawnText(p.undrawn), 'Dosyanın bazı parçaları çizilemedi: 2 resim eksik ya da bozuk, 1 maske eksik, 1 şekil okunamadı. Videoyu izleyip kontrol edin.');
  });

  const spec = (over = {}) =>
    JSON.stringify({
      ver: '1.1.0',
      movie: { viewBox: { width: 100, height: 100 }, fps: 20, frames: 2 },
      images: { a: 'resim' },
      sprites: [
        { imageKey: 'a', frames: [{ alpha: 1, layout: { x: 0, y: 0, width: 50, height: 50 }, transform: { a: 1, b: 0, c: 0, d: 1, tx: 10, ty: 0 }, clipPath: 'M0 0H50V20H0Z' }, {}] },
        { imageKey: 'v.vector', frames: [{ alpha: 1, shapes: [{ type: 'rect', args: { x: 0, y: 80, width: 20, height: 20, cornerRadius: 0 }, styles: { fill: [0, 0, 1, 1] } }] }, { alpha: 1, shapes: [{ type: 'keep' }] }] },
      ],
      ...over,
    });

  test('SVGA 1.x (zip, movie.spec) ve 1.5 (zip, movie.binary) okunur', async () => {
    const one = zip({ 'movie.spec': spec(), 'resim.png': red });
    const p = draw(one);
    near(p.at(30, 10), [255, 0, 0, 255]);
    clear(p.at(30, 30));
    near(p.at(10, 90, 0), [0, 0, 255, 255]);
    near(p.at(10, 90, 1), [0, 0, 255, 255]);
    clear(p.at(30, 10, 1));
    const binary = movie({ images: { a: Buffer.from('resim') }, sprites: [sprite('a', [{}])] });
    near(draw(zip({ 'movie.binary': binary, 'resim.png': red })).at(50, 50), [255, 0, 0, 255]);
    assert.deepEqual(await svgaInfo(save(one), { minMs: 100 }), { w: 100, h: 100, fps: 20, frames: 2, images: 1, sounds: 0, ms: 100 });
  });

  test('1.x de aynı sınırlarla: uzun, bozuk ve boş olan reddedilir', async () => {
    const info = (b) => svgaInfo(save(b), { minMs: 100 });
    const long = { movie: { viewBox: { width: 100, height: 100 }, fps: 20, frames: 320 } };
    await assert.rejects(info(zip({ 'movie.spec': spec(long), 'resim.png': red })), { message: /^Video en çok 15 saniye/ });
    for (const b of [Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), Buffer.alloc(64)]), zip({ 'baska.txt': 'x' }), zip({ 'movie.spec': '{bozuk' }), zip({ 'movie.spec': '[]' })]) await assert.rejects(info(b), { message: /^SVGA okunamadı/ });
  });

  test('yalnız şekilli (resimsiz) SVGA da kabul edilir', async () => {
    assert.equal((await svgaInfo(save(svga({ frames: 30, sprites: [sprite('a.vector', Array(30).fill({}))] })))).frames, 30);
  });
});
