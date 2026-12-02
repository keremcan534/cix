import assert from 'node:assert/strict';
import { test } from 'node:test';

import { addBeatSource, newBeatFinder, onBeat, reportLoudness } from '@/lib/live/beat';

/** A drum on every `gap` ms over a quiet floor, read every 40 ms. */
const drum = (gap: number, ms: number, floor = 0.1) => Array.from({ length: ms / 40 }, (_, i) => ({ t: 10_000 + i * 40, v: (i * 40) % gap < 80 ? 0.6 : floor }));

test('vuruş: 120 ve 100 vuruşluk davul bulunur; sessizlikte ve sabit seste yok', () => {
  for (const gap of [480, 600]) {
    const f = newBeatFinder();
    const hits = drum(gap, 9_600).filter((x) => f.feed(x.v, x.t)).length;
    assert.ok(Math.abs(hits - 9_600 / gap) <= 2, `${gap}: ${hits}`);
    assert.ok(Math.abs(f.gap() - gap) < 60, `${gap}: ${f.gap()}`);
  }
  const quiet = newBeatFinder();
  assert.equal(drum(500, 8_000, 0).filter((x) => quiet.feed(0.01, x.t)).length, 0);
  const flat = newBeatFinder();
  assert.ok(drum(500, 8_000).filter((x) => flat.feed(0.4, x.t)).length <= 1);
  assert.equal(flat.feed(Number.NaN, 1), false);
});

test('dinleme yalnız dans varken sürer; bozuk kaynak dansı bozmaz', () => {
  let on = 0;
  const off = addBeatSource(() => (on++, () => void on--));
  const bad = addBeatSource(() => {
    throw new Error('yok');
  });
  assert.equal(on, 0);
  let beats = 0;
  const a = onBeat(() => beats++);
  const b = onBeat(() => {});
  assert.equal(on, 1);
  for (const x of drum(500, 4_000)) reportLoudness('m', x.v, x.t);
  assert.ok(beats >= 6, String(beats));
  a();
  assert.equal(on, 1);
  b();
  assert.equal(on, 0);
  off();
  bad();
});
