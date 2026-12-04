// The mic heart's levels (lib/bond-link heartTier): each shows at least what the level under it shows.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { heartTier } from '@/lib/bond-link';

test('every Kalp Seviyesi shows more than the one under it, in no part less', () => {
  for (let l = 2; l <= 10; l++) {
    const under = Object.entries(heartTier(l - 1));
    const here = heartTier(l) as Record<string, number>;
    assert.ok(under.every(([k, v]) => here[k] >= v), `Lv${l}`);
    assert.ok(under.some(([k, v]) => here[k] > v), `Lv${l}`);
  }
});

test('an unknown or hidden level falls back inside 1–10', () => {
  assert.deepEqual(heartTier(0), heartTier(1));
  assert.deepEqual(heartTier(NaN), heartTier(1));
  assert.deepEqual(heartTier(99), heartTier(10));
});
