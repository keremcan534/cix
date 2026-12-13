// Erkek → the logo's blue, everyone else → today's pink, unchanged (owners, 13 Dec 2026). theme.ts needs
// react-native, so its palettes are read as text here and run through the same lib/tone the theme uses.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BRAND_BLUE, contrast, inTone, luminance, toBlue, toBlueDeep, toneFor } from '@/lib/tone';
import { WORD_CYAN } from '@/lib/intro-timeline';

const THEME = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../src/theme.ts'), 'utf8');
const HEXES = [...new Set(THEME.match(/#[0-9A-Fa-f]{6}\b/g) ?? [])];
const rgb = (h: string): [number, number, number] => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

describe('whose app is blue', () => {
  test('Erkek, hidden or not, is blue', () => {
    assert.equal(toneFor(true, 'Erkek'), 'blue');
  });
  test('Kadın, no gender yet and signed out stay pink', () => {
    assert.equal(toneFor(true, 'Kadın'), 'pink');
    assert.equal(toneFor(true, undefined), 'pink');
    assert.equal(toneFor(true, null), 'pink');
    assert.equal(toneFor(false, 'Erkek'), 'pink');
  });
});

describe('the blue palette', () => {
  test('the blue is the opening\'s own cyan', () => {
    assert.equal(BRAND_BLUE, WORD_CYAN);
    assert.equal(toBlue('#FF5FA2'), BRAND_BLUE);
  });

  test('pink stays exactly as it is', () => {
    for (const h of HEXES) assert.equal(inTone('pink', h), h);
    assert.equal(inTone('pink', 'rgba(255,95,162,0.14)'), 'rgba(255,95,162,0.14)');
  });

  test('every brand pink of the theme turns blue at the same luminance, so every contrast stays', () => {
    let turned = 0;
    for (const h of HEXES) {
      const b = toBlue(h);
      if (b === h) continue;
      turned++;
      const [r, g, bl] = rgb(b);
      assert.ok(bl >= r && g >= r, `${h} → ${b} is blue`);
      if (h === '#FF5FA2' || h === '#F0468E') continue; // the hero pair: the logo's cyan, brighter (dark ink on it reads better)
      // Same luminance up to 8-bit rounding: any contrast with it moves by under 1.5%.
      const ratio = (luminance(rgb(b)) + 0.05) / (luminance(rgb(h)) + 0.05);
      assert.ok(Math.abs(ratio - 1) < 0.015, `${h} → ${b} keeps its luminance`);
    }
    assert.ok(turned >= 30, `${turned} pinks turned`);
  });

  test('text on the blue fills reads as well as on the pink ones', () => {
    // White on the chip fill, dark ink on the hero fill, the light scheme's pink text on its paper.
    assert.ok(contrast(rgb(toBlue('#B81F66')), [255, 255, 255]) >= 4.5);
    assert.ok(contrast(rgb(toBlue('#FF5FA2')), rgb(toBlue('#2A0A18'))) >= 7);
    assert.ok(contrast(rgb(toBlue('#B81F66')), rgb(toBlue('#FBF4F7'))) >= 4.5);
    assert.ok(contrast(rgb(toBlue('#FF5FA2')), rgb(toBlue('#160E12'))) >= 6.7);
  });

  test('coral, red, gold, green and the diamond\'s blue keep their colors', () => {
    for (const h of ['#FF6576', '#C8304A', '#C93C4F', '#D93A45', '#CC2E3A', '#F6BD60', '#9A6408', '#22C55E', '#15803D', '#7DD3FC', '#0369A1', '#FFFFFF']) {
      assert.equal(toBlue(h), h);
    }
  });

  test('rgba, the veil triple, shadows and 8-digit hex turn too', () => {
    assert.match(toBlue('rgba(255,95,162,0.14)'), /^rgba\(\d+,\d+,\d+,0\.14\)$/);
    assert.notEqual(toBlue('22,14,18'), '22,14,18');
    assert.match(toBlue('0 4px 14px rgba(120,20,70,0.2)'), /^0 4px 14px rgba\(\d+,\d+,\d+,0\.2\)$/);
    assert.equal(toBlue('0 4px 14px rgba(0,0,0,0.35)'), '0 4px 14px rgba(0,0,0,0.35)');
    assert.equal(toBlue('#FF5FA280'), `${BRAND_BLUE}80`);
  });

  test('deep map keeps numbers and functions', () => {
    const f = (a: number) => `rgba(42,21,32,${a})`;
    const out = toBlueDeep({ n: 1, f, list: ['#B81F66', 'dark'] });
    assert.equal(out.n, 1);
    assert.equal(out.f, f);
    assert.equal(out.list[1], 'dark');
    assert.notEqual(out.list[0], '#B81F66');
  });
});

describe('rooms and calls follow my tone', () => {
  // The fixed dark surfaces build their styles with tonedSheet (theme), so a man's room chrome is blue too. Kept on
  // their own palette on purpose: PK (pink team vs blue team), seat colors one picks, role marks, gift, heart, bond,
  // rocket, lucky and dance art, and the room decor.
  const ROOM = resolve(dirname(fileURLToPath(import.meta.url)), '../src/components/room');
  const OWN_PALETTE = new Set(['couple-links.tsx', 'mic-heart.tsx', 'pk.tsx', 'pk-premium.tsx', 'pk-result.tsx', 'room-rocket.tsx', 'room-bonds.tsx', 'lucky-banner.tsx', 'seat-color-sheet.tsx', 'dance-lights.native.tsx', 'dance-lights.tsx', 'gift-combo.tsx', 'decor.tsx', 'role-mark.tsx', 'seat-pouf.tsx']);
  test('no room file builds a plain StyleSheet but those with their own palette', () => {
    for (const f of readdirSync(ROOM).filter((n) => n.endsWith('.tsx'))) {
      if (OWN_PALETTE.has(f)) continue;
      assert.ok(!readFileSync(resolve(ROOM, f), 'utf8').includes('StyleSheet.create('), `${f} uses tonedSheet`);
    }
  });
});
