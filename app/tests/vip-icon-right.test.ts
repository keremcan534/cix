/// <reference types="node" />
// VIP ikonu (owners, 16 Dec 2026): the 15 small icons on an avatar's top right are a VIP right of their own. The VIP
// screen lists it and shows the picked level's icon; the avatar draws the same icon; only the VIP levels there are
// (Seviye ve VIP ayarları, 1–10 today) ever show one, and the pictures past them stay in the app unused.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { VIP_ICON_ART, vipIconFor, vipTier } from '@/data/economy';
import { vipLevelCount, vipRightsOf } from '@/lib/levels-live-core';
import { VIP_SET_RIGHTS, rightNote, withSetRights } from '@/lib/vip-screen';
import type { LiveLevels } from '@/lib/levels-live-core';

const APP = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (file: string) => readFileSync(resolve(APP, file), 'utf8');
const liveWith = (n: number) => ({ vip: { levels: Array.from({ length: n }, (_, i) => ({ level: i + 1, points: (i + 1) * 1000, name: `VIP ${i + 1}` })) } }) as unknown as LiveLevels;

describe('VIP ikonu', () => {
  test('yalnız var olan VIP seviyelerinde ikon var; fazlasında hiç yok', () => {
    assert.equal(vipLevelCount(null), 10);
    assert.equal(vipLevelCount(liveWith(10)), 10);
    const n = vipLevelCount(null);
    for (let l = 1; l <= n; l++) assert.equal(vipIconFor(l, n), VIP_ICON_ART[l - 1], `VIP ${l}`);
    for (const l of [0, -1, 1.5, NaN, 11, 12, 15, 16]) assert.equal(vipIconFor(l, n), null, `VIP ${l}`);
    // A live list with fewer levels shows fewer icons; a longer one stops at the last picture (no last-icon repeat).
    assert.equal(vipIconFor(8, vipLevelCount(liveWith(7))), null);
    assert.equal(vipIconFor(15, 20), VIP_ICON_ART[14]);
    assert.equal(vipIconFor(16, 20), null);
    // VIP levels carry no picture of their own: every icon goes through vipIconFor.
    assert.equal('art' in (vipTier(1) ?? {}), false);
  });

  test('11–15 görselleri silinmedi, yalnız gösterilmiyor', () => {
    assert.equal(VIP_ICON_ART.length, 15);
    const art = read('src/components/Art.tsx');
    for (const name of VIP_ICON_ART) {
      const m = art.match(new RegExp(`'${name}': require\\('\\.\\./\\.\\./(assets/art/[^']+)'\\)`));
      assert.ok(m && existsSync(resolve(APP, m[1])), name);
    }
  });

  test('VIP ekranında "VIP ikonu" hakkı var, seviye 1 açık, seçili seviyenin ikonunu çizer', () => {
    const right = VIP_SET_RIGHTS.find((r) => r.name === 'VIP ikonu');
    assert.deepEqual({ level: right?.level, set: right?.set }, { level: 1, set: 'icon' });
    assert.ok(withSetRights(vipRightsOf(null)).some((r) => r.set === 'icon'));
    assert.match(rightNote(right!, true, 'VIP 3', 'VIP 1'), /köşesinde seviyene özel VIP ikonu/);
    const card = read('src/components/vip/vip-rights.tsx');
    const body = card.slice(card.indexOf('function RightCard'));
    assert.match(body, /const icon = vipIconFor\(level, vipLevelCount\(useLevels\(\)\)\)/);
    assert.match(body, /right\.set === 'icon' \? \(icon \? \{ source: artSource\(icon\)/);
  });

  test('avatar köşesindeki ikon aynı kaynaktan, resimli çerçevede yok', () => {
    const ui = read('src/components/ui.tsx');
    const avatar = ui.slice(ui.indexOf('function FramedAvatarBase'), ui.indexOf('export type ChipSize'));
    assert.match(avatar, /const vipLevels = vipLevelCount\(useLevels\(\)\);\n  const icon = noVipIcon \? null : vipIconFor\(vipLevel, vipLevels\)/);
    // Drawn wherever the photo has no picture frame: animated frame, ring, no ring (turned off), animated photo.
    assert.ok((avatar.match(/<Art name=\{icon\}/g) ?? []).length >= 2);
    assert.ok(avatar.indexOf('if (art)') < avatar.indexOf('<Art name={icon}'));
    assert.doesNotMatch(avatar, /tier\.art/);
    // The VIP screen's own level badge stays the set's (a separate picture).
    assert.match(read('src/components/vip/vip-hero.tsx'), /levelArtFor\(level\.level\)/);
  });

  test('ikon dizisine yalnız vipIconFor dokunur', () => {
    for (const file of ['src/components/ui.tsx', 'src/components/vip/vip-rights.tsx', 'src/components/room/live-room.tsx', 'src/lib/room-entrance.ts'])
      assert.doesNotMatch(read(file), /VIP_ICON_ART\[|tier\.art|\.art\b.*vipTier/, file);
  });
});
