/// <reference types="node" />
// The ornaments' clocks (lib/beat) and the app in the background. With a room open the phone keeps the app's timers
// going behind the home screen (modules/similar-room-service), so a clock that isn't stopped steps 30 times a second
// for no one.
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { afterEach, beforeEach, mock, test } from 'node:test';

register('./live-stub-hooks.mjs', { parentURL: import.meta.url, data: ['react-native', 'react', '@/lib/motion-scope'] });
const { AppState } = (await import('react-native')) as unknown as { AppState: { currentState: string } };
const { BEAT_FPS, SLOW_FPS, useCycle, useSlowCycle } = await import('@/lib/beat');

const g = globalThis as unknown as {
  __animated: { sets: number };
  __appState: { change: (s: string) => void; listeners: Set<unknown> };
  __hooks: { mount: (hook: () => unknown) => { draws: number; unmount: () => void } };
};
const go = (s: string) => {
  AppState.currentState = s;
  g.__appState.change(s);
};
/** The steps taken in `ms`, 10 ms at a time as a phone's timers fire (one long tick runs a timer set on the way at its end). */
const steps = (ms: number) => {
  const from = g.__animated.sets;
  for (let t = 0; t < ms; t += 10) mock.timers.tick(10);
  return g.__animated.sets - from;
};

beforeEach(() => {
  AppState.currentState = 'active';
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_000_000 });
});
afterEach(() => mock.timers.reset());

test('ekrandayken süsler adımını atar; arka planda hiç adım atmaz, dönünce hemen sürer', () => {
  const fast = g.__hooks.mount(() => useCycle(3200, true));
  const slow = g.__hooks.mount(() => useSlowCycle(20_000, true));
  const shown = steps(10_000);
  assert.ok(shown >= 10 * (BEAT_FPS + SLOW_FPS - 1), `ekranda: ${shown}`);
  go('background');
  assert.equal(steps(60_000), 0, 'arka planda adım yok');
  const before = g.__animated.sets;
  go('active');
  assert.equal(g.__animated.sets - before, 2, 'dönüşte iki saat de beklemeden adım atar');
  assert.ok(steps(10_000) >= shown - 2, 'dönünce eski hızında');
  assert.equal(fast.draws, 1, 'arka plana gidip gelmek hiçbir şeyi yeniden çizdirmez');
  fast.unmount();
  slow.unmount();
});

test('iPhone: bildirim paneli (inactive) arka plan değildir, süsler sürer', () => {
  const c = g.__hooks.mount(() => useCycle(3200, true));
  go('inactive');
  assert.ok(steps(1_000) >= BEAT_FPS - 1);
  go('active');
  const n = steps(1_000);
  assert.ok(n >= BEAT_FPS - 1 && n <= BEAT_FPS + 1, `tek saat: ${n}`);
  c.unmount();
});

test('arka plandayken açılan ya da kapanan süs: dönünce doğru sayıda saat', () => {
  const a = g.__hooks.mount(() => useCycle(3200, true));
  go('background');
  const b = g.__hooks.mount(() => useCycle(1600, true));
  assert.equal(steps(5_000), 0);
  a.unmount();
  go('active');
  assert.ok(steps(1_000) >= BEAT_FPS - 1, 'kalan süs sürer');
  b.unmount();
  assert.equal(steps(5_000), 0, 'süs kalmayınca saat durur');
  go('background');
  go('active');
  assert.equal(steps(5_000), 0, 'dönüş, durmuş saati başlatmaz');
  assert.equal(g.__appState.listeners.size, 0, 'dinleyici kalmaz');
});
