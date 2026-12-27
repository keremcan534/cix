// A list with sticky headers never clips its rows on Android (28 Dec 2026, Kazanç Detayları went blank). React Native turns the
// clipping off by itself while such a list has a header, so a list whose first header comes with its data switches it while rows are
// detached; the next row then has no place, Android drops the whole app and only the splash colour stays.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const SRC = join(import.meta.dirname, '..', 'src');
const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx'));
/** Every opening tag that asks for sticky headers. */
const STICKY = /<(?:Animated\.)?(?:FlatList|SectionList|ScrollView)\b(?:(?!\n\s*<\/?[A-Z]|\/>).|\n(?!\s*<))*?\b(?:stickyHeaderIndices|stickySectionHeadersEnabled)\b[\s\S]*?(?=\n\s*\/?>)/g;

test('yapışkan başlıklı liste Android\'de satır sökmez', () => {
  let seen = 0;
  for (const f of files) {
    for (const [tag] of readFileSync(join(SRC, f), 'utf8').matchAll(STICKY)) {
      seen++;
      assert.match(tag, /removeClippedSubviews=\{false\}/, `${f}: stickyHeaderIndices olan liste removeClippedSubviews={false} ister`);
    }
  }
  assert.ok(seen > 0, 'Kazanç Detayları listesi bulunmalı');
});
