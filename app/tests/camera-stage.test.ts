// Kameralar mümkün olduğunca büyük (owners, 1 Jan 2027): a room with camera seats draws them edge to edge, touching, right
// under the header, over smaller mics (lib/camera-stage). Nothing of it overlaps, leaves the screen or takes the chat's room.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { FRAME_ART_SIZES } from '@/data/frame-art';
import { ROOM_LAYOUTS, type RoomLayout } from '@/data/room-layouts';
import { MIC_ROOM, TILE_LEAST, bigShape, cameraShape, fitCameras, isCameraStage, placeCameras, teamShape, type CamShape } from '@/lib/camera-stage';
import { CHAT_LEAST, CHAT_ROOM, STAGE_PAD, fitMics } from '@/lib/room-split';
import { seatArt, seatRoom } from '@/lib/seat-cell';
import { FACE_STD, seatHeight, type Fitted } from '@/lib/seat-fit';
import { tileSeat } from '@/lib/stage-rows';

const CAMS = ROOM_LAYOUTS.filter((l) => isCameraStage(l.layoutSchema));
const get = (id: string) => ROOM_LAYOUTS.find((l) => l.id === id)!;
const shapeOf = (id: string) => cameraShape(get(id).layoutSchema);
const BAR = 48;
/** What stage, Balkon bar and chat share on a phone (the status and navigation bars, a 52 px header and 60 px controls off). */
const box = (h: number, bars: number) => h - bars - 52 - 60;
const PHONES = [{ w: 360, box: box(800, 52) }, { w: 412, box: box(915, 56) }, { w: 320, box: box(640, 24) }];
const fitIn = (shape: CamShape, w: number, b: number, boards = 0, boss = false) =>
  fitMics<Fitted>((h, like, spare) => fitCameras(shape, w, h, { boss }, like, spare), null, b, BAR, 280, boards);
function stage(shape: CamShape, w: number, b: number, boards = 0) {
  const fit = fitIn(shape, w, b, boards);
  return { fit, at: placeCameras(shape, w, fit) };
}
const area = (t: { w: number; h: number }[]) => t.reduce((sum, x) => sum + x.w * x.h, 0);

describe('Kamera kutuları', () => {
  test('onaylanan ölçüler, 360×800 telefon', () => {
    const size = (id: string) => stage(shapeOf(id), 360, PHONES[0].box).at.tiles.map((t) => `${t.w}x${t.h}`);
    const near = (got: string, w: number, h: number) => {
      const [a, b] = got.split('x').map(Number);
      assert.ok(Math.abs(a - w) <= 1 && Math.abs(b - h) <= 3, `${got}, beklenen ${w}x${h}`);
    };
    near(size('video-5')[0], 360, 338);
    near(size('video-4-big')[1], 180, 338);
    size('video-8-quad').forEach((t) => near(t, 180, 169));
    size('video-10-six').forEach((t) => near(t, 120, 169));
    near(size('video-4-tiles')[0], 180, 212);
  });

  test('kutular birbirine ve ekranın iki kenarına değer; hiçbir şey üst üste binmez, taşmaz', () => {
    for (const l of CAMS)
      for (const p of PHONES)
        for (const boards of [0, 66]) {
          const shape = cameraShape(l.layoutSchema);
          const { fit, at } = stage(shape, p.w, p.box, boards);
          const where = `${l.id} ${p.w} pano ${boards}`;
          assert.equal(at.tiles.length + at.mics.length, l.microphoneCapacity, where);
          assert.equal(Math.min(...at.tiles.map((t) => t.x)), 0, where);
          const right = Math.max(...at.tiles.map((t) => t.x + t.w));
          if (shape.side.length) assert.ok(right >= p.w - 120 && right < p.w, where);
          else assert.equal(right, p.w, where);
          // No gap: the tiles fill their block to the pixel.
          assert.equal(area(at.tiles), right * at.block, where);
          const cells = [...at.tiles, ...at.mics.map((m) => ({ ...m, h: seatHeight(fit.face) }))];
          for (const c of cells) assert.ok(c.x >= 0 && c.y >= 0 && c.x + c.w <= p.w && c.y + c.h <= at.height, where);
          cells.forEach((a, i) =>
            cells.slice(i + 1).forEach((b) => assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${where}: ${a.index} ve ${b.index}`)),
          );
          assert.equal(at.height, fit.height, where);
        }
  });

  test('3 kamerada oda sahibi solda boydan boya, ikisi sağda üst üste', () => {
    for (const id of ['video-7', 'video-12', 'video-3-tiles']) {
      const { tiles, block } = stage(shapeOf(id), 360, PHONES[0].box).at;
      assert.deepEqual([tiles[0].x, tiles[0].y, tiles[0].w, tiles[0].h], [0, 0, 180, block]);
      assert.ok(tiles[1].x === 180 && tiles[2].x === 180 && tiles[2].y === tiles[1].h);
    }
  });

  test('sohbete yer kalır ve sahne kaymaz; yer dar olunca önce kutu küçülür, kapalı kamerada yüz yine sığar', () => {
    for (const l of CAMS)
      for (const w of [320, 360, 390, 412, 480, 640])
        for (let b = 500; b <= 900; b += 20) {
          const { fit, at } = stage(cameraShape(l.layoutSchema), w, b);
          const where = `${l.id} ${w} ${b}`;
          assert.ok(fit.height <= b - BAR - STAGE_PAD - CHAT_LEAST, where);
          // Two whole lines of chat, unless the tiles would be small.
          if (Math.min(...at.tiles.map((t) => t.h)) > 130 && !shapeOf(l.id).side.length) assert.ok(fit.height <= b - BAR - STAGE_PAD - CHAT_ROOM, where);
          for (const t of at.tiles) {
            assert.ok(t.h >= TILE_LEAST, `${where}: ${t.h}`);
            const s = tileSeat(t.w, t.h);
            assert.ok(s.y + seatHeight(s.size) <= t.h, `${where}: kapalı kameradaki koltuk taşar`);
          }
        }
  });

  test('telefon büyüdükçe kutu küçülmez; pano kutuyu büyütmez', () => {
    for (const l of CAMS) {
      let last = 0;
      for (let b = 430; b <= 1000; b += 7) {
        const shape = cameraShape(l.layoutSchema);
        const t = fitIn(shape, 390, b).tile!;
        assert.ok(t >= last, `${l.id} ${b}: ${t} < ${last}`);
        assert.ok(fitIn(shape, 390, b, 60).tile! <= t, l.id);
        last = t;
      }
    }
  });

  test('Patron koltuğunun yeri hesaba katılır', () => {
    const shape = shapeOf('video-5');
    assert.ok(fitIn(shape, 360, 636, 0, true).tile! < fitIn(shape, 360, 636).tile!);
    assert.ok(fitIn(shape, 360, 636, 0, true).height <= 636 - BAR - STAGE_PAD - CHAT_LEAST);
  });
});

describe('Kameralı düzende mikrofonlar', () => {
  test('resim 38 (dar telefonda 34), dokunulan yer küçülmez; sesli odalar 52 kalır', () => {
    assert.equal(FACE_STD, 52);
    for (const l of CAMS.filter((x) => cameraShape(x.layoutSchema).mics.length))
      for (const p of PHONES) {
        const { fit, at } = stage(cameraShape(l.layoutSchema), p.w, p.box);
        assert.ok(fit.face <= (p.w < 340 ? 34 : 38) && fit.face >= 30, `${l.id} ${p.w}: ${fit.face}`);
        if (p.w >= 360) assert.equal(fit.face, 38, l.id);
        for (const m of at.mics) assert.ok(m.w >= 60 && seatHeight(fit.face) >= 66, `${l.id} ${p.w}: ${m.w}`);
      }
    for (const l of ROOM_LAYOUTS.filter((x) => x.modeId !== 'video')) assert.equal(isCameraStage(l.layoutSchema), false, l.id);
  });

  test('hiçbir çerçeve kesilmez; her sırada aynı pay', () => {
    for (const art of Object.values(FRAME_ART_SIZES)) for (const face of [30, 34, 38]) assert.equal(seatArt(art, face, seatRoom(face, 60, MIC_ROOM)).clip, false);
    for (const l of CAMS) for (const m of stage(cameraShape(l.layoutSchema), 360, 636).at.mics) assert.equal(m.top, MIC_ROOM, l.id);
  });
});

describe('İzleyicinin büyütmesi', () => {
  test('büyüyen kişinin arkası bütün sahne, bütün mikrofonlar altında kalır', () => {
    for (const l of CAMS as RoomLayout[]) {
      const shape = cameraShape(l.layoutSchema);
      const cams = shape.cams.flat();
      for (const who of cams) {
        const big = bigShape(shape, who);
        const { at } = stage(big, 360, 636);
        assert.deepEqual(at.tiles.map((t) => [t.index, t.x, t.w]), [[who, 0, 360]], l.id);
        assert.deepEqual(at.mics.map((m) => m.index).sort((a, b) => a - b), [...shape.mics.flat(), ...shape.side].sort((a, b) => a - b), l.id);
        for (const row of big.mics) assert.ok(row.length <= 5);
      }
    }
  });
});

describe('Takım PK', () => {
  const seats = (n: number) => Array.from({ length: n }, (_, i) => `u${i}`);
  test('kameralar kalır: kırmızı solda, mavi sağda; mikrofonlar kendi tarafının altında; kimse kaybolmaz', () => {
    for (const l of CAMS)
      for (const p of PHONES) {
        const n = l.microphoneCapacity;
        const side = (i: number) => (i % 2 ? ('blue' as const) : ('red' as const));
        const shape = teamShape(cameraShape(l.layoutSchema), seats(n).map((_, i) => side(i)));
        const { at } = stage(shape, p.w, p.box, 66);
        const all = [...at.tiles, ...at.mics];
        assert.deepEqual(all.map((x) => x.index).sort((a, b) => a - b), seats(n).map((_, i) => i), `${l.id} ${p.w}`);
        for (const x of all) assert.ok(side(x.index) === 'red' ? x.x + x.w <= p.w / 2 : x.x >= p.w / 2, `${l.id} ${p.w}: ${x.index}`);
        for (const t of at.tiles) assert.ok(t.h >= TILE_LEAST, `${l.id} ${p.w}: ${t.h}`);
      }
  });

  test('takımda olmayan ve boş koltuklar az dolu tarafa gider', () => {
    const shape = teamShape({ cams: [[0, 1], [2, 3]], mics: [], side: [] }, ['red', 'red', null, null]);
    assert.deepEqual(shape.teams!.red.cams, [0, 1]);
    assert.deepEqual(shape.teams!.blue.cams, [2, 3]);
  });

  test('kamerası olmayan takımın mikrofonları boş kalan yarıyı doldurur', () => {
    const shape = teamShape(shapeOf('video-5'), ['red', 'blue', 'blue', 'red', 'blue']);
    const { at } = stage(shape, 360, 636, 66);
    assert.deepEqual(at.tiles.map((t) => [t.index, t.x, t.w]), [[0, 0, 180]]);
    assert.ok(at.mics.filter((m) => m.index !== 3).every((m) => m.x >= 180 && m.y < at.block));
  });
});
