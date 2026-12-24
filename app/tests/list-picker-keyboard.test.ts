/// <reference types="node" />
// The city list's search box stays in sight while it is typed in. The sheet sits at the bottom of the screen: as tall as
// its rows, it shrank with every letter, and at "burs" (one city left) the box and Bursa itself went under the keyboard
// (reported from an iPhone, 24 Dec 2026; the same on Android, whose window doesn't shrink for the keyboard either).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const src = readFileSync(new URL('../src/components/list-picker.tsx', import.meta.url), 'utf8');
const sheet = src.slice(src.indexOf('export function ListSheet'), src.indexOf('export function CityPicker'));

test('liste klavyenin üstünde açılır: sayfanın tamamı KeyboardAvoid içinde', () => {
  assert.match(sheet, /<Modal[^>]*>\s*(\{\/\*[\s\S]*?\*\/\}\s*)?<KeyboardAvoid style=\{s\.wrap\}>/);
  assert.match(sheet, /<\/KeyboardAvoid>\s*<\/Modal>/);
  // It measures itself from the top of the screen, so it has to fill the modal.
  assert.match(src, /wrap: \{ flex: 1 \}/);
});

test('aramalı listenin boyu sonuç sayısına bağlı değil', () => {
  assert.match(sheet, /style=\{\[s\.sheet, search && s\.searchSheet,/);
  assert.match(src, /searchSheet: \{ height: '70%' \}/);
});

test('her harfte sonuçlar baştan gösterilir', () => {
  assert.match(sheet, /onChangeText=\{find\}/);
  assert.match(sheet, /const find = [\s\S]*?setQ\(text\);[\s\S]*?scrollToOffset\(\{ offset: 0, animated: false \}\)/);
});
