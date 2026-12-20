// Şiir, Şarkı and PK (306): each type starts with its own theme, the themes open at their room levels, and the app's
// guide gets the live numbers with the rules.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { startApi } from './harness.mjs';

const h = startApi({ AUTO_MUTE_REFUSALS: '0' });

test('yeni türler, temaları ve rehberin sayıları', async () => {
  const u = await h.signUp('Meraklı');
  const [st, meta] = await h.call('GET', '/api/events/meta', undefined, u.session);
  assert.equal(st, 200, meta.error);
  const level = Object.fromEntries(meta.themes.map((t) => [t.id, t.minLevel]));
  assert.deepEqual([level.siir, level.sarki, level.pk], [1, 2, 3]);
  for (const [id, name] of [['siir', 'Şiir'], ['sarki', 'Şarkı'], ['pk', 'PK']]) {
    const c = meta.categories.find((x) => x.id === id);
    assert.deepEqual([c?.name, c?.theme], [name, id]);
  }
  assert.deepEqual([meta.rules.earlyMinutes, meta.rules.strikeLimit, meta.rules.blockDays, meta.rules.reminders], [10, 3, 14, ['hour', 'quarter', 'start']]);
});
