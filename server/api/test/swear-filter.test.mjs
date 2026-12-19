// The swear filter (swear-filter.mjs) against the corpus it shares with the app (app/tests/swear-filter.test.ts):
// swearing is refused however it is typed, everyday Turkish that looks like it passes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { checkSwear } from '../swear-filter.mjs';

const { refused, fine } = JSON.parse(readFileSync(new URL('./swear-filter-corpus.json', import.meta.url), 'utf8'));

test('küfür reddedilir', () => assert.deepEqual(refused.filter((t) => checkSwear(t)), []));
test('benzeyen günlük kelimeler geçer', () => assert.deepEqual(fine.filter((t) => !checkSwear(t)), []));
test('yazı olmayan değer geçer', () => {
  for (const v of [null, undefined, 12, '😍', '???']) assert.equal(checkSwear(v), true);
});
