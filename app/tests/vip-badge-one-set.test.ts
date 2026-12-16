/// <reference types="node" />
// One VIP badge set (owners, 16 Dec 2026: a room seat showed a star the VIP screen never shows): every badge an avatar
// or name row draws is the VIP screen's own picture for the level (components/vip/level-art), and the old 15-level
// art (`vip-01-uye` … `vip-15-imparator`) is gone from the app.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { vipTier } from '@/data/economy';
import { LEVEL_ART_TOP, levelArtFor } from '@/lib/vip-screen';

const APP = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (file: string) => readFileSync(resolve(APP, file), 'utf8');
const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));

describe('VIP rozeti: tek set', () => {
  test('avatar rozeti VIP ekranının o seviyedeki rozetiyle aynı kaynaktan gelir', () => {
    const ui = read('src/components/ui.tsx');
    const seat = ui.slice(ui.indexOf('function VipSeatBadge'), ui.indexOf('export const FramedAvatar'));
    assert.match(seat, /VIP_LEVEL_ART\[level\]\.badge\.source/);
    const avatar = ui.slice(ui.indexOf('function FramedAvatarBase'), ui.indexOf('export type ChipSize'));
    assert.match(avatar, /const badge = levelArtFor\(vipLevel\)/);
    // Every badge the avatar draws is the set's: picture frames still draw none (ArtFrame comes first).
    assert.equal((avatar.match(/<VipSeatBadge level=\{badge\}/g) ?? []).length, 3);
    assert.ok(avatar.indexOf('if (art)') < avatar.indexOf('<VipSeatBadge'));
    assert.doesNotMatch(avatar, /tier\.art|<Art /);
    // The VIP screen's hero picks its badge the same way.
    assert.match(read('src/components/vip/vip-hero.tsx'), /levelArtFor\(level\.level\)/);
  });

  test('seviye eşlemesi VIP ekranınınki: 1–10 kendi rozeti, üstü 10.', () => {
    assert.equal(levelArtFor(0), null);
    assert.equal(levelArtFor(1), 1);
    assert.equal(levelArtFor(7), 7);
    assert.equal(levelArtFor(12), LEVEL_ART_TOP);
    for (let n = 1; n <= LEVEL_ART_TOP; n++) assert.ok(existsSync(resolve(APP, `assets/vip/levels/badge-${n}.webp`)), `badge-${n}`);
  });

  test('eski 15 seviyelik rozet seti uygulamada yok', () => {
    assert.equal('art' in (vipTier(1) ?? {}), false);
    assert.equal(readdirSync(resolve(APP, 'assets/art')).filter((f) => /^vip-\d\d-/.test(f)).length, 0);
    for (const file of walk(resolve(APP, 'src'))) {
      if (!/\.(ts|tsx)$/.test(file)) continue;
      const text = readFileSync(file, 'utf8');
      assert.doesNotMatch(text, /'vip-\d\d-[a-z]+'|VIP_ART\b|tier\.art\b/, file);
    }
  });
});
