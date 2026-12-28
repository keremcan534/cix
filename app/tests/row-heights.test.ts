import assert from 'node:assert/strict';
import { test } from 'node:test';

import { RowHeights } from '@/lib/row-heights';

const ids = (n: number) => Array.from({ length: n }, (_, i) => `k${i}`);
/** A list as the phone draws it: the first row stands under `top`, each row where the ones before it end. */
function draw(rows: RowHeights, order: string[], top: number, heightOf: (id: string) => number, gap = 0) {
  let y = top;
  order.forEach((id, i) => {
    rows.drawn(id, i, y, heightOf(id));
    y += heightOf(id) + gap;
  });
}
const tall = (id: string) => (Number(id.slice(1)) % 5 ? 100 : 91);

test('yeni sırada her satırın yeri gerçek yeridir: üstteki bölüm unutulmaz', () => {
  const rows = new RowHeights(100);
  const was = ids(40);
  rows.order(was);
  draw(rows, was, 240, tall);
  const now = [was[33]!, ...was.filter((_, i) => i !== 33)];
  rows.order(now);
  let y = 240;
  now.forEach((id, i) => {
    assert.deepEqual(rows.place(i), { index: i, offset: y, length: tall(id) });
    y += tall(id);
  });
});

test('satır arası boşluk da sayılır', () => {
  const rows = new RowHeights(110, 8);
  const list = ids(12);
  rows.order(list);
  draw(rows, list, 500, () => 90, 8);
  assert.equal(rows.place(11).offset, 500 + 11 * 98);
});

test('ölçülmemiş satır ötekilerin ortalaması kadar sayılır, hiç ölçü yokken tahmin kadar', () => {
  const rows = new RowHeights(100);
  rows.order(['a', 'b', 'c']);
  assert.deepEqual(rows.place(2), { index: 2, offset: 200, length: 100 });
  rows.drawn('a', 0, 240, 80);
  assert.deepEqual(rows.place(2), { index: 2, offset: 400, length: 80 });
});

test('üstteki bölüm uzayınca ve bir satır büyüyünce yerler yenilenir', () => {
  const rows = new RowHeights(100);
  rows.order(['a', 'b']);
  draw(rows, ['a', 'b'], 240, () => 100);
  rows.drawn('a', 0, 260, 100);
  assert.equal(rows.place(1).offset, 360);
  rows.drawn('a', 0, 260, 120);
  assert.equal(rows.place(1).offset, 380);
});
