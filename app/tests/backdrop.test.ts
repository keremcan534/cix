/// <reference types="node" />
// The photo behind each screen (components/fx/backdrop-look, scenes). The dark theme's look is the owners' approved one
// and must not move; the light theme draws a daylight version of the same photo under a thin veil (owners, 1 Jan 2027:
// "açık modun arka planı sönük kalıyor").
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { backdropLook } from '@/components/fx/backdrop-look';

const app = resolve(import.meta.dirname, '..');
const read = (f: string) => readFileSync(resolve(app, f), 'utf8');
const DARK = '22,14,18';
const PAPER = '251,244,247';
/** The two schemes' own part of theme.ts (it can't be loaded here: it needs react-native). */
const theme = read('src/theme.ts');
const light = theme.slice(theme.indexOf('const LIGHT: Theme'));

const alphas = (colors: readonly string[]) => colors.map((c) => Number(c.match(/,([\d.]+)\)$/)![1]));
const near = (got: number[], want: number[]) => {
  assert.equal(got.length, want.length);
  got.forEach((g, i) => assert.ok(Math.abs(g - want[i]) < 1e-9, `${got} ≠ ${want}`));
};
const linear = (c: number) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
const luminance = ([r, g, b]: number[]) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);

describe('Ekran arka planı', () => {
  test('koyu mod: örtü ve resim bugünkü değerlerde', () => {
    const plain = backdropLook({}, 0.9, true, DARK);
    assert.equal(plain.opacity, 0.9);
    assert.ok(plain.colors.every((c) => c.startsWith(`rgba(${DARK},`)));
    near(alphas(plain.colors), [0.7, 0.18, 0.3, 0.86]);
    near(alphas(backdropLook({ veilTop: 0.5 }, 0.9, true, DARK).colors), [0.5, 0.18, 0.3, 0.86]); // Odalar
    near(alphas(backdropLook({ veil: 0.5 }, 0.9, true, DARK).colors), [0.7, 0.5, 0.62, 0.86]); // Çarşı
    assert.equal(backdropLook({}, 0.5, true, DARK).opacity, 0.5); // Mesajlar
    assert.match(theme.slice(0, theme.indexOf('const LIGHT: Theme')), /veil: '22,14,18',\s+glow: 1,/);
  });

  test('açık mod: resim belli, örtü ince; üstte ve altta biraz kalın', () => {
    for (const strength of [0.5, 0.9]) {
      const { opacity, colors } = backdropLook({ veil: 0.5, veilTop: 0.5 }, strength, false, PAPER);
      assert.ok(opacity >= 0.7, `resim ${opacity}`);
      const [top, mid, low, bottom] = alphas(colors);
      assert.ok(mid <= 0.1 && low <= 0.2, 'kartların arasında örtü ince');
      assert.ok(top > mid && bottom > low && top <= 0.65 && bottom <= 0.5);
    }
  });

  test('açık modda soluk yazı en koyu yerde bile okunur (4,5:1)', () => {
    // The darkest tone scripts/gunduz-sahne.py leaves in a daylight photo.
    const floor = Number(read('scripts/gunduz-sahne.py').match(/^FLOOR, CEIL = ([\d.]+)/m)![1]);
    const grey = 255 * (1.055 * floor ** (1 / 2.4) - 0.055);
    const paper = PAPER.split(',').map(Number);
    const dim = light.match(/textDim: '#(\w{6})'/)![1].match(/../g)!.map((h) => parseInt(h, 16));
    const { opacity, colors } = backdropLook({}, 0.9, false, PAPER);
    const veil = Math.min(...alphas(colors));
    const behind = paper.map((p) => (grey * opacity + p * (1 - opacity)) * (1 - veil) + p * veil);
    const ratio = (luminance(behind) + 0.05) / (luminance(dim) + 0.05);
    assert.ok(ratio >= 4.5, `kontrast ${ratio.toFixed(2)}`);
  });

  test('her sahnenin gündüz resmi var; koyu mod kendi resmini kullanır', () => {
    const scenes = [...read('src/components/fx/scenes.ts').matchAll(/photo: require\('([^']+)'\), day: require\('([^']+)'\)/g)];
    assert.equal(scenes.length, 10);
    for (const [, photo, day] of scenes) {
      assert.equal(day, photo.replace(/\.jpg$/, '-gunduz.webp'));
      assert.ok(existsSync(resolve(app, 'src/components/fx', day)), day);
    }
    assert.match(read('src/components/fx/surface.tsx'), /dark \? scene\.photo : scene\.day/);
  });
});
