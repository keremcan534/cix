// Two test files running at once never get the same API port, even with process ids 2000 apart.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { takeSlot } from './harness.mjs';

test('aynı sayıya denk gelen iki test dosyası ayrı kapı alır', async () => {
  const first = await takeSlot(4285);
  const second = await takeSlot(6285);
  assert.notEqual(first, second);
  assert.ok(second >= 0 && second < 2000);
});
