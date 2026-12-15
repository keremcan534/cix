/// <reference types="node" />
// A person without a photo looks the same on every screen (owners, 15 Dec 2026: "çok farklı gösteriyor her yerde"):
// components/photo NoFace is the one placeholder, and the screens that drew their own silhouette use it.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');

describe('Fotoğrafsız kişinin tek görünüşü', () => {
  test('Photo, Avatar ve çerçeveli avatar aynı yer tutucuyu çizer', () => {
    assert.match(src('components/photo.tsx'), /export function NoFace\(/);
    assert.match(src('components/photo.tsx'), /return <NoFace style=/);
    const ui = src('components/ui.tsx');
    assert.equal((ui.match(/<NoFace /g) ?? []).length, 2, 'Avatar ve FaceImage');
    assert.doesNotMatch(ui, /name="person"/);
  });

  test('ekranlar kendi silüetini çizmez', () => {
    for (const f of [
      'app/kullanici/[id].tsx',
      'components/profile-design.tsx',
      'app/koruma/index.tsx',
      'components/fx/global-gift-banner.tsx',
      'components/fx/win-banner.tsx',
      'components/match-lobby.tsx',
    ]) {
      assert.doesNotMatch(src(f), /<Ionicons name="person"/, f);
    }
  });

  test('yer tutucu ekranın şemasına değil tonuma göre: koyu disk, ortada yarı boy kişi', () => {
    const p = src('components/photo.tsx');
    assert.match(p, /tonedThemes\[tone\]\.dark/);
    assert.match(p, /side \* 0\.5/);
  });
});
