/// <reference types="node" />
// Çift mikrofon bağlantısı only between two partners SIDE BY SIDE on one mic row (the owners, 30 Nov 2026: "1 numarada
// diğeri 30 numarada otursa çaprazda olsa kalp çıkıyor … yalnızca yan yana oturduğunda çıksın"). The rule is the seats'
// own row (lib/bond-link gridBeside / rowBeside, the same the stage draws with), so these tests walk whole stages: the
// classic grid at every column count, and every layout of data/room-layouts.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import type { RoomBond } from '@/data/bonds';
import { ROOM_LAYOUTS, type LayoutSchema } from '@/data/room-layouts';
import { bondParts, gridBeside, rowBeside, type SeatCouple } from '@/lib/bond-link';

const SRC = resolve(import.meta.dirname, '../src');
const people = (n: number) => Array.from({ length: n }, (_, i) => `u${i}`);

type Drawn = { from: number; to: number; couple?: number; heart?: number | null };
/** Every line the classic grid draws (`cols` to a row): the left seat's line, with the right seat's knot to match. */
function gridLinks(seats: (string | null)[], cols: number, couples: SeatCouple[], bonds: RoomBond[] = []): Drawn[] {
  const out: Drawn[] = [];
  seats.forEach((_, i) => {
    const { next, prev } = gridBeside(i, seats.length, cols);
    const p = bondParts(bonds, seats, i, next, prev, couples);
    if (p.line && next) {
      const knot = bondParts(bonds, seats, next.index, gridBeside(next.index, seats.length, cols).next, gridBeside(next.index, seats.length, cols).prev, couples).knot;
      assert.deepEqual(knot, p.line, `sağdaki koltuk (${next.index}) aynı çizginin düğümünü çizer`);
      out.push({ from: i, to: next.index, couple: p.line.couple, heart: p.line.bond.heart });
    }
  });
  return out;
}
/** The rows a layout draws, as StageLayout walks them (stage slots by row, left to right; the side column has none). */
function layoutLinks(s: LayoutSchema, seats: (string | null)[], couples: SeatCouple[]): Drawn[] {
  const out: Drawn[] = [];
  const stage = s.slots.filter((x) => x.area === 'stage');
  for (let r = 0; r < s.rows; r++) {
    const xs = stage.filter((x) => x.row === r);
    xs.forEach((x, k) => {
      const { next, prev } = rowBeside(xs, k, 8);
      const p = bondParts([], seats, x.index, next, prev, couples);
      if (p.line && next) out.push({ from: x.index, to: next.index, couple: p.line.couple });
    });
  }
  return out;
}
const pair = (a: number, b: number, level = 6): SeatCouple => ({ a: `u${a}`, b: `u${b}`, level });

describe('Çift mikrofon bağlantısı yalnız yan yana', () => {
  test('klasik ızgara (5 sütun, 30 mikrofon): 3 ile 4 bağlanır; 1 ile 30, aynı sırada uzak, çapraz ve alt sıra: hiçbir şey', () => {
    const seats = people(30);
    assert.deepEqual(gridLinks(seats, 5, [pair(2, 3)]), [{ from: 2, to: 3, couple: 6, heart: null }], 'yan yana: 3 ve 4 numara');
    assert.deepEqual(gridLinks(seats, 5, [pair(3, 2)]), [{ from: 2, to: 3, couple: 6, heart: null }], 'sağdaki sırası önce yazılmış çift de');
    assert.deepEqual(gridLinks(seats, 5, [pair(0, 29)]), [], '1 ile 30');
    assert.deepEqual(gridLinks(seats, 5, [pair(1, 3)]), [], 'aynı sırada, arada biri var');
    assert.deepEqual(gridLinks(seats, 5, [pair(1, 6)]), [], 'alt alta');
    assert.deepEqual(gridLinks(seats, 5, [pair(1, 7)]), [], 'çapraz');
    assert.deepEqual(gridLinks(seats, 5, [pair(4, 5)]), [], 'sıra sonu (5) ile alttaki sıranın başı (6)');
  });

  test('her sütun sayısında sıra sonu ile alt sıranın başı komşu değil; sıradaki her ikili komşu', () => {
    for (const cols of [1, 2, 3, 4, 5, 6]) {
      for (const n of [cols, cols * 2 + 1, 30]) {
        const seats = people(n);
        for (let i = 0; i + 1 < n; i++) {
          const linked = gridLinks(seats, cols, [pair(i, i + 1)]).length === 1;
          const sameRow = Math.floor(i / cols) === Math.floor((i + 1) / cols);
          assert.equal(linked, sameRow, `${cols} sütun, ${n} koltuk: ${i + 1} ile ${i + 2}`);
        }
        // Two seats apart are never neighbours.
        for (let i = 0; i + 2 < n; i++) assert.deepEqual(gridLinks(seats, cols, [pair(i, i + 2)]), [], `${cols} sütun: ${i + 1} ile ${i + 3}`);
      }
    }
  });

  test('odada 7 çift dağınıkken yalnız yan yana oturan 2 çift çizilir', () => {
    const seats = people(30);
    const couples = [pair(0, 29), pair(2, 3, 4), pair(5, 12), pair(9, 10), pair(16, 17, 9), pair(20, 26), pair(21, 27)];
    // 5 columns: 3–4 same row; 10–11 are seats 9 (row 2's last) and 10 (row 3's first): not neighbours; 17–18 same row.
    assert.deepEqual(
      gridLinks(seats, 5, couples).map((d) => [d.from, d.to, d.couple]),
      [
        [2, 3, 4],
        [16, 17, 9],
      ],
    );
  });

  test('her oda düzeninde: yalnız aynı sıradaki iki komşu mikrofon; ev sahibi, video ve ana yuva, yan sütun: yok', () => {
    for (const l of ROOM_LAYOUTS) {
      const s = l.layoutSchema;
      const seats = people(s.slots.length);
      for (const x of s.slots) {
        for (const y of s.slots) {
          if (x.index >= y.index) continue;
          const drawn = layoutLinks(s, seats, [pair(x.index, y.index)]);
          const want =
            x.area === 'stage' &&
            y.area === 'stage' &&
            x.row === y.row &&
            y.col === x.col + 1 &&
            x.kind === 'mic' &&
            y.kind === 'mic' &&
            !x.host &&
            !y.host;
          assert.equal(drawn.length, want ? 1 : 0, `${l.id}: ${x.index + 1} ile ${y.index + 1}`);
        }
      }
    }
  });

  test('çift bağlantısı bağın kendi çizgisinin yerine çizilir (üst üste iki çizgi yok); bağ listesinde yoksa seviye gizli', () => {
    const rel: RoomBond = { a: 'u1', b: 'u2', kind: 'cift', level: 12, rel: true, heart: 5 };
    const seats = people(5);
    assert.deepEqual(gridLinks(seats, 5, [pair(1, 2, 5)], [rel]), [{ from: 1, to: 2, couple: 5, heart: 5 }]);
    // Lv1–3 (no couple from the server): the bond's own line, with the Kalp Seviyesi's heart.
    const plain = bondParts([rel], seats, 1, { index: 2, gap: 0 });
    assert.deepEqual(plain.line, { bond: rel, gap: 0 });
    // A couple the room's bond list leaves out (a partner hid their bonds): the link, no level.
    const alone = bondParts([], seats, 1, { index: 2, gap: 0 }, undefined, [pair(1, 2, 7)]).line;
    assert.equal(alone?.couple, 7);
    assert.deepEqual([alone?.bond.rel, alone?.bond.heart], [true, null]);
  });

  test('oda artık koltukları ölçüp her yere çizgi çekmiyor; ızgara ve düzen aynı komşuluk kuralını kullanıyor', () => {
    const room = readFileSync(resolve(SRC, 'components/room/live-room.tsx'), 'utf8');
    assert.doesNotMatch(room, /<CoupleLinks\b/, 'koltuk ölçen eski çizim kalktı');
    assert.match(room, /bondParts\([^)]*linkCouples\)/, 'çiftler koltuğun kendi bağ çizgisine gider');
    assert.match(room, /gridBeside\(i, allSeats\.length, f\.cols\)/, 'klasik ızgara');
    const stage = readFileSync(resolve(SRC, 'components/room/stage-layout.tsx'), 'utf8');
    assert.match(stage, /rowBeside\(xs, k, micGap\)/, 'oda düzenleri');
    const links = readFileSync(resolve(SRC, 'components/room/couple-links.tsx'), 'utf8');
    assert.doesNotMatch(links, /measureInWindow/, 'koltuk konumu ölçülmüyor');
  });
});
