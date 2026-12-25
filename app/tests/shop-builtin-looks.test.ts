// Yönetim › Mağaza: the app's own items given a new look (owners, 25 Dec 2026). What the server sends for one replaces
// the app's own drawing on this phone: Çarşı's card, the room, the profile; one with nothing changed stays the app's.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { COSMETICS, type Cosmetic } from '@/data/catalog';
import { mergeShop, parseLiveShop } from '@/lib/shop-live-core';

const url = (n: string) => `https://dosya.example/${n}`;
const LOOKS: Partial<Record<Cosmetic['kind'], { sent: object; drawn: object }>> = {
  frame: { sent: { art: { url: url('c.png'), hole: 0.3, motion: { url: url('c.webp') } } }, drawn: { art: { url: url('c.png'), hole: 0.3, motion: { url: url('c.webp') } } } },
  bubble: { sent: { look: { colors: ['#112233', '#445566'], text: '#FFFFFF' } }, drawn: { bubble: { colors: ['#112233', '#445566'], text: '#FFFFFF' } } },
  wave: { sent: { look: { style: 'ring', colors: ['#FF0000'] } }, drawn: { wave: { style: 'ring', colors: ['#FF0000'] } } },
  specialId: { sent: { icon: { url: url('i.png') } }, drawn: { icon: { url: url('i.png') } } },
};
const row = (c: Cosmetic, x: object = {}) => ({ sku: c.id, kind: c.kind, name: c.name, price: 10, days: 30, minVip: 0, builtin: true, ...x });
const merged = (c: Cosmetic, x?: object) => mergeShop(COSMETICS, parseLiveShop({ items: [row(c, x)] })).find((m) => m.id === c.id)!;

describe('Çarşı: uygulamanın eski ürünü yeni görünüşüyle', () => {
  for (const [kind, look] of Object.entries(LOOKS)) {
    test(`${kind}: her biri panelden gelen görünüşle çizilir; değişmeyen uygulamadaki gibi kalır`, () => {
      const all = COSMETICS.filter((c) => c.kind === kind);
      assert.ok(all.length > 0);
      for (const c of all) {
        assert.deepEqual(merged(c, look.sent).remote, look.drawn, c.id);
        assert.equal(merged(c).remote, undefined, `${c.id}: değişmedi`);
      }
    });
  }
  test('giriş efekti: yeni video, plaka ve ikon; yalnız ikon değişince efekt uygulamanınki kalır', () => {
    const plate = { x: 0.5, y: 0.5, w: 0.6, size: 0.04, color: '#FFFFFF', bold: true };
    for (const c of COSMETICS.filter((e) => e.kind === 'entry')) {
      const all = merged(c, { video: true, plate, icon: { url: url('i.png') } }).remote!;
      assert.equal(all.video, true, c.id);
      assert.equal(all.plate?.w, 0.6);
      assert.deepEqual(all.icon, { url: url('i.png') });
      assert.deepEqual(merged(c, { icon: { url: url('i.png') } }).remote, { icon: { url: url('i.png') } });
    }
  });
  test('uygulamanın kendi ses halkası, panelden gelen görünüşü Çarşı’da da mikrofonda da giyer', () => {
    // The component needs React Native, so it is read as text: the panel's look comes before the app's own.
    const src = readFileSync(new URL('../src/components/room/voice-wave.tsx', import.meta.url), 'utf8');
    assert.match(src, /if \(isWave\(wave\)\) return cosmeticById\(wave\)\?\.remote\?\.wave \?\? OWN_LOOKS\[wave\]\(voice\);/);
    const parts = readFileSync(new URL('../src/components/room/parts.tsx', import.meta.url), 'utf8');
    assert.match(parts, /\) : shopLook \? \([\s\S]{0,200}\) : dress \? \(/, 'balonda da önce panelinki');
  });
  test('telefonda saklanan liste yeniden okununca görünüş kaybolmaz', () => {
    const items = COSMETICS.filter((c) => LOOKS[c.kind]).map((c) => row(c, LOOKS[c.kind]!.sent));
    const once = parseLiveShop({ items })!;
    assert.deepEqual(parseLiveShop(JSON.parse(JSON.stringify(once))), once);
  });
});
