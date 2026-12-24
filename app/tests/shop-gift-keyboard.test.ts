/// <reference types="node" />
// The shop's gift sheet stays above the keyboard. The window doesn't shrink for it (edge to edge), and the sheet was
// pinned to the bottom of the screen: at 393×852 with a 336 px keyboard the ID box, the note and the "Hediye et" button
// were all behind it (measured 24 Dec 2026). Padding alone moved nothing, as an absolute sheet ignores it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const src = readFileSync(new URL('../src/components/shop-gift-sheet.tsx', import.meta.url), 'utf8');
const styleOf = (name: string) => src.match(new RegExp(`\\n  ${name}: \\{([^\\n]*)\\}`))?.[1] ?? '';

test('hediye sayfası klavyenin üstünde açılır: tamamı KeyboardAvoid içinde', () => {
  assert.match(src, /<MotionCover>\s*(\{\/\*[\s\S]*?\*\/\}\s*)?<KeyboardAvoid style=\{styles\.wrap\}>/);
  assert.match(src, /<\/KeyboardAvoid>\s*<\/MotionCover>/);
  // It measures itself from the top of the screen, so it has to fill the modal.
  assert.match(styleOf('wrap'), /flex: 1, justifyContent: 'flex-end'/);
});

test('sayfa klavyenin bıraktığı yere sığar: alta çivili değil, daralır, saatin altına girmez', () => {
  assert.ok(styleOf('sheet'));
  assert.doesNotMatch(styleOf('sheet'), /position: 'absolute'/);
  assert.match(styleOf('sheet'), /flexShrink: 1/);
  assert.match(src, /styles\.sheet, \{ marginTop: top,/);
});

test('kısa not listeyle kaymaz: 30 kişilik listede de klavye açılınca görünür', () => {
  const list = src.slice(src.indexOf('<ScrollView'), src.indexOf('</ScrollView>'));
  assert.ok(list.includes("Kişinin uygulama ID'si"));
  assert.ok(!list.includes('Hediyeye kısa not'));
  assert.ok(src.indexOf('Hediyeye kısa not') > src.indexOf('</ScrollView>'));
});
