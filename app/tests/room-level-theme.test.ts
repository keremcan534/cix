// Oda seviyesi renk ve rozet sistemi (lib/room-level-theme): the owners' 15 names and colours exactly as on their sheet,
// one badge file and one ribbon per level, and every colour the screen draws text or lines with readable (WCAG AA).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { ROOM_XP_THRESHOLDS } from '@/data/catalog';
import { LEVEL_TEXT, ROOM_LEVEL_THEMES, contrast, levelPalette, mix, roomLevelTheme } from '@/lib/room-level-theme';

const app = path.resolve(import.meta.dirname, '..');

test('15 seviye, sahiplerin görselindeki ad ve renklerle', () => {
  assert.equal(ROOM_LEVEL_THEMES.length, ROOM_XP_THRESHOLDS.length);
  assert.deepEqual(
    ROOM_LEVEL_THEMES.map((t) => [t.level, t.name, t.primaryColor]),
    [
      [1, 'Başlangıç', '#CD8B54'],
      [2, 'Gelişim', '#9CA3AF'],
      [3, 'Samimiyet', '#FF6B9E'],
      [4, 'Birlik', '#00B386'],
      [5, 'Yükseliş', '#FFD34D'],
      [6, 'Keşif', '#00D4E6'],
      [7, 'Öncü', '#3B82F6'],
      [8, 'Seçkin', '#7B61FF'],
      [9, 'İtibar', '#A855F7'],
      [10, 'Kudret', '#FF4D4D'],
      [11, 'Zirve', '#FF8A00'],
      [12, 'Işıltı', '#FF2DAA'],
      [13, 'Asalet', '#C62828'],
      [14, 'Destan', '#1E3A8A'],
      [15, 'Efsane', '#FFD700'],
    ],
  );
  assert.equal(new Set(ROOM_LEVEL_THEMES.map((t) => t.primaryColor)).size, 15, 'her seviyenin rengi ayrı');
  for (const t of ROOM_LEVEL_THEMES) {
    for (const k of ['level', 'name', 'primaryColor', 'backgroundColor', 'badgeAsset', 'badgeSymbol'] as const) assert.ok(t[k], `Lv.${t.level} ${k}`);
    assert.match(t.backgroundColor, /^#[0-9A-F]{6}$/);
  }
});

test('her seviyenin rozeti ve tabelası var; ekran hepsini RoomArt’tan okur', () => {
  const art = fs.readFileSync(path.join(app, 'src/components/RoomArt.tsx'), 'utf8');
  for (const t of ROOM_LEVEL_THEMES) {
    for (const f of [`${t.badgeAsset}.webp`, `${t.badgeAsset}-tabela.webp`]) {
      assert.ok(fs.existsSync(path.join(app, 'assets/room/levels', f)), f);
      assert.ok(art.includes(`assets/room/levels/${f}'`), `RoomArt ${f}`);
    }
  }
  // The old shared badges (Bronz, Gümüş, Elmas…) are gone: the names are the levels' own.
  assert.ok(!/oda-seviye-(bronz|gumus|altin|madalya|kalp|elmas|nisan|tac|uc-disli)/.test(art));
});

test('okunurluk: yazılar, çizgiler ve kilitli haklar her seviyenin zemininde AA', () => {
  for (const t of ROOM_LEVEL_THEMES) {
    const g = t.backgroundColor;
    const lv = `Lv.${t.level} ${t.name}`;
    assert.ok(contrast(LEVEL_TEXT.primary, g) >= 7, `${lv} ana yazı`);
    assert.ok(contrast(LEVEL_TEXT.secondary, g) >= 4.5, `${lv} ikincil yazı`);
    assert.ok(contrast(LEVEL_TEXT.unlocked, g) >= 4.5, `${lv} açık hak`);
    assert.ok(contrast(t.locked, g) >= 4.5, `${lv} kilitli hak`);
    assert.ok(contrast(t.accent, g) >= 3, `${lv} vurgu`);
    assert.ok(contrast(t.onPrimary, t.pill) >= 4.5, `${lv} isim şeridi`);
    assert.ok(contrast('#FFFFFF', t.heading) >= 4.5, `${lv} başlık şeridi`);
    // The page's top, the cards, the panels and the headings are the level's own colour, as vivid as text allows: the
    // white and the light grey text on them still read.
    const pal = levelPalette(t);
    for (const c of [...pal.card, ...pal.page, pal.panel, t.heading]) {
      assert.ok(contrast(LEVEL_TEXT.primary, c) >= 4.5, `${lv} beyaz yazı ${c}`);
      assert.ok(contrast(LEVEL_TEXT.secondary, c) >= 4.5, `${lv} ikincil yazı ${c}`);
    }
    for (const c of [pal.panel, ...pal.page.slice(1)]) assert.ok(contrast(LEVEL_TEXT.unlocked, c) >= 4.5, `${lv} açık hak ${c}`);
    for (const c of [pal.panel]) assert.ok(contrast(t.locked, c) >= 3, `${lv} kilitli hak paneli ${c}`);
  }
  // The dark navy, the deep red and the silver needed help; their accents are lightened, not their names' colours.
  assert.notEqual(roomLevelTheme(14).accent, '#1E3A8A');
  assert.equal(roomLevelTheme(14).primaryColor, '#1E3A8A');
});

test('sınır dışı seviye en yakın seviyeyi alır; renk karışımı', () => {
  assert.equal(roomLevelTheme(0).level, 1);
  assert.equal(roomLevelTheme(99).level, 15);
  assert.equal(roomLevelTheme(Number.NaN).level, 1);
  assert.equal(mix('#000000', '#FFFFFF', 0.5), '#808080');
  assert.equal(contrast('#000000', '#FFFFFF').toFixed(0), '21');
});

test('sayfa seviyenin kendi rengini taşır: koyu renkler aynen, açık renkler okunacak kadar koyulaşır', () => {
  // Deep enough already: the page's top is the level's own colour.
  assert.equal(roomLevelTheme(14).heading, roomLevelTheme(14).primaryColor, 'Lv.14 Destan');
  // The bright ones keep their hue (the strongest channel stays the strongest).
  const strongest = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)).reduce((b, v, i, a) => (v > a[b] ? i : b), 0);
  for (const t of ROOM_LEVEL_THEMES.filter((x) => x.level !== 2)) assert.equal(strongest(t.heading), strongest(t.primaryColor), `Lv.${t.level} ${t.heading}`);
});
