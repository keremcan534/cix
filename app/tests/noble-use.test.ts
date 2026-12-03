// The Rütbe page says where each open right is used (lib/noble-use).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { NOBLE_RIGHTS } from '@/data/status';
import { rightUseOf } from '@/lib/noble-use';

test('every right the app gives has its sentence', () => {
  for (const r of NOBLE_RIGHTS) {
    if (r.soon && !r.engine) continue;
    assert.ok(rightUseOf(r)?.how, r.name);
  }
});
