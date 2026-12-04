import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import { dropPlayer } from '@/lib/drop-player';

test('müzik çalar bırakılınca önce susar, sonra silinir; bir adım hata verse de öbürleri yapılır', () => {
  const did: string[] = [];
  const p = { volume: 0.6, pause: () => void did.push('pause'), remove: () => { did.push('remove'); throw new Error('yok'); }, release: () => void did.push('release') };
  dropPlayer(p);
  assert.deepEqual(did, ['pause', 'remove', 'release']);
  assert.equal(p.volume, 0);
  dropPlayer(null);
});

test('oda müziği ve giriş müziği çıplak remove() ile bırakılmaz (Android çalmaya devam eder)', () => {
  for (const f of ['components/room/room-music.tsx', 'components/rank/entry-music.ts']) {
    const s = readFileSync(resolve(import.meta.dirname, '../src', f), 'utf8');
    assert.ok(!/\bp\??\.remove\(\)/.test(s), f);
    assert.match(s, /dropPlayer\(p\)/, f);
  }
});
