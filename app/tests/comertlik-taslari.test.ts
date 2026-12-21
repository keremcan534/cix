/// <reference types="node" />
// Cömertlik taşları (owners, 21 Dec 2026): every Cömertlik group's small badge in the name rows is drawn on its own
// stone (components/wealth-art WealthStone), cut from the owners' sheet; Yankı keeps its pill.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const src = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');

test('her Cömertlik grubunun taşı var, rozet taşla çizilir', () => {
  const looks = [...src('data/wealth.ts').matchAll(/look: '([a-z-]+)'/g)].map((m) => m[1]).slice(0, 11);
  assert.deepEqual(looks, ['kuvars', 'opal', 'akik', 'ametist', 'topaz', 'zumrut', 'yakut', 'safir', 'pirlanta', 'hazine', 'efsane']);
  const art = src('components/wealth-art.tsx');
  for (const k of looks) {
    assert.ok(existsSync(new URL(`../assets/levels/comertlik/tas-${k}.webp`, import.meta.url)), `tas-${k}.webp`);
    assert.match(art, new RegExp(`  ${k}: require\\('../../assets/levels/comertlik/tas-${k}\\.webp'\\)`));
  }
  const bubble = src('components/ui.tsx');
  assert.match(bubble, /if \(kind === 'wealth' && hasStone\(t\.look\)\) return <WealthStone/);
});
