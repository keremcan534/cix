/// <reference types="node" />
// The app's own moving frames (components/fx/frame-art, a sheet of 26 pictures of 85 ms) step on the slow clock
// (lib/beat), all together with what else moves slowly: a full mic room of them had the phone draw ~34 times a second
// for a picture that changes 12 times. Every picture must still be shown, once, in its turn.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { resolve } from 'node:path';
import { afterEach, beforeEach, mock, test } from 'node:test';

register('./live-stub-hooks.mjs', { parentURL: import.meta.url, data: ['react-native', 'react', '@/lib/motion-scope'] });
const { AppState } = (await import('react-native')) as unknown as { AppState: { currentState: string } };
const { SLOW_FPS, SLOW_STEP_MS, turnsOf, useSlowCycle } = await import('@/lib/beat');

const g = globalThis as unknown as { __animated: { sets: number }; __hooks: { mount: (hook: () => unknown) => { value: { v: number }; unmount: () => void } } };
const FRAMES = 26;
const MS = 85;

beforeEach(() => {
  AppState.currentState = 'active';
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_000_000 });
});
afterEach(() => mock.timers.reset());

test('yavaş saatin adımı çerçevenin bir resmi kadardır', () => {
  const pictures = turnsOf(FRAMES * MS) * FRAMES;
  assert.equal(60_000 / pictures, SLOW_STEP_MS);
  assert.ok(Math.abs(SLOW_STEP_MS - MS) < 1, `bir resim ${SLOW_STEP_MS} ms`);
  assert.ok(Math.abs(1000 / SLOW_STEP_MS - SLOW_FPS) < 0.5);
  const src = readFileSync(resolve(import.meta.dirname, '../src/components/fx/frame-art.tsx'), 'utf8');
  assert.match(src, new RegExp(`frames: ${FRAMES}, ms: ${MS}`));
  assert.match(src, /useSlowCycle\(SHEET\.frames \* SHEET\.ms, true\)/);
  assert.doesNotMatch(src, /Animated\.loop/, 'kendi tam hızlı döngüsü yok');
});

test('iki dakika boyunca her resim sırayla ve bir kez; saat gecikse de atlamaz', () => {
  const c = g.__hooks.mount(() => useSlowCycle(FRAMES * MS, true));
  const turns = turnsOf(FRAMES * MS);
  const shown: number[] = [];
  let sets = g.__animated.sets;
  // The phone's timers fire on the screen's next refresh: here every 16 ms, at times two refreshes late.
  for (let t = 0; t < 120_000; ) {
    const d = t % 7 === 0 ? 32 : 16;
    mock.timers.tick(d);
    t += d;
    if (g.__animated.sets === sets) continue;
    sets = g.__animated.sets;
    shown.push(Math.floor(((c.value.v * turns) % 1) * FRAMES));
  }
  c.unmount();
  assert.ok(shown.length >= 1_395 && shown.length <= 1_410, `adım: ${shown.length}`);
  const jumps = shown.slice(1).filter((f, i) => f !== (shown[i] + 1) % FRAMES).length;
  assert.equal(jumps, 0, 'atlanan ya da iki kez gösterilen resim yok');
});

// Seen on a phone, 24 Dec 2026 (owners: "ekranda gidip geliyor çerçeve bir anda"): between two pictures the sheet slides
// from one to the next within the last thousandth of the step (components/fx/frame-art sheetShift), so a step taken just
// there draws half of each beside the face.
test('saat hangi anda adım atarsa atsın çerçeve iki resmin arasında kalmaz', () => {
  const turns = turnsOf(FRAMES * MS);
  let between = 0;
  for (let ms = 0; ms < 60_000; ms++) {
    mock.timers.setTime(1_020_000 + ms);
    // A clock steps as soon as something hangs on it, whatever the moment.
    const c = g.__hooks.mount(() => useSlowCycle(FRAMES * MS, true));
    const at = ((c.value.v * turns) % 1) * FRAMES;
    if (at % 1 > 0.99 || at % 1 < 0.01) between += 1;
    c.unmount();
  }
  assert.equal(between, 0, 'resim sınırına düşen an yok');
});
