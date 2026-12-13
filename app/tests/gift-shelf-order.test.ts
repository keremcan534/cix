// Hediye kutusu raf sırası (owners, 13 Dec 2026): Sezonluk, Muzip'ten hemen sonra.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('Sezonluk Muzip’ten hemen sonra', () => {
  const src = readFileSync(new URL('../src/components/room/gift-sheet.tsx', import.meta.url), 'utf8');
  const keys = [...src.slice(src.indexOf('const SHELVES'), src.indexOf('const CATEGORY_SHELVES')).matchAll(/key: '(\w+)'/g)].map((m) => m[1]);
  assert.deepEqual(keys, ['global', 'hot', 'lucky', 'couple', 'family', 'gameplay', 'season', 'privilege', 'rank', 'fav', 'bag']);
});
