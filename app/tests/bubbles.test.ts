// Süslü balonlar (data/bubbles): each one sold is in the Mağaza's catalog, and white words read on its body.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { RANK_BUBBLES, SHOP_BUBBLES } from '@/data/bubbles';
import { COSMETICS } from '@/data/catalog';

const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const onWhite = (hex: string) => 1.05 / (lum(hex) + 0.05);

describe('Süslü balonlar', () => {
  test('yirmi mağaza balonu, iki doğum günü balonu, beş rütbe balonu; satılan her balon katalogda', () => {
    assert.equal(Object.keys(SHOP_BUBBLES).length, 22);
    assert.equal(Object.keys(RANK_BUBBLES).length, 5);
    for (const id of Object.keys(SHOP_BUBBLES)) assert.ok(COSMETICS.some((c) => c.id === id && c.kind === 'bubble'), id);
  });
  test('beyaz yazı her balonda okunur', () => {
    for (const [id, d] of [...Object.entries(SHOP_BUBBLES), ...Object.entries(RANK_BUBBLES)])
      for (const c of d.body) assert.ok(onWhite(c) >= 4.5, `${id} ${c}: ${onWhite(c).toFixed(2)}`);
  });
});
