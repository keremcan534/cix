/// <reference types="node" />
// Cömertlik taşları (owners, 21 Dec 2026): every Cömertlik group's small badge in the name rows is drawn on its own
// stone (components/wealth-art WealthStone), cut from the owners' sheet; Yankı's too, from its own sheet.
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
  assert.match(bubble, /if \(hasStone\(t\.look\)\) return <WealthStone kind=\{kind\}/);
});

test('her Yankı grubunun taşı var (21 Aralık)', () => {
  const looks = [...src('data/charm.ts').matchAll(/look: '([a-z-]+)'/g)].map((m) => m[1]);
  assert.deepEqual(looks, ['kivilcim', 'isilti', 'parilti', 'safak', 'ay-isigi', 'yildiz', 'kutup-yildizi', 'gokkusagi', 'kutup-isigi', 'efsane-yanki']);
  const art = src('components/wealth-art.tsx');
  for (const k of looks) {
    assert.ok(existsSync(new URL(`../assets/levels/yanki/tas-${k}.webp`, import.meta.url)), `tas-${k}.webp`);
    assert.match(art, new RegExp(`  '${k}': require\\('../../assets/levels/yanki/tas-${k}\\.webp'\\)`));
  }
});
