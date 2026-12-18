// Hediye kutusu raf sırası (owners, 13 Dec 2026): Sezonluk, Muzip'ten hemen sonra; Ayrıcalık (18 Dec 2026) Sezonluk'tan
// hemen önce, eski VIP ve Rütbe raflarının yerinde.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('Ayrıcalık Sezonluk’tan hemen önce, VIP ve Rütbe rafları onun içinde', () => {
  const src = readFileSync(new URL('../src/components/room/gift-sheet.tsx', import.meta.url), 'utf8');
  const keys = [...src.slice(src.indexOf('const SHELVES'), src.indexOf('const CATEGORY_SHELVES')).matchAll(/key: '(\w+)'/g)].map((m) => m[1]);
  assert.deepEqual(keys, ['global', 'hot', 'lucky', 'couple', 'family', 'gameplay', 'ayricalik', 'season', 'fav', 'bag']);
});
