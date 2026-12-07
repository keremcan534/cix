/// <reference types="node" />
// Timed reads of the room (lib/live/while-active): none while the app is in the background, one on the way back.
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { mock, test } from 'node:test';

register('./live-stub-hooks.mjs', { parentURL: import.meta.url, data: ['react-native'] });
const { AppState } = (await import('react-native')) as unknown as { AppState: { currentState: string; addEventListener: unknown } };
const { BACK_GAP_MS, everyWhileActive } = await import('@/lib/live/while-active');

const listeners = new Set<(s: string) => void>();
AppState.addEventListener = (_: string, f: (s: string) => void) => (listeners.add(f), { remove: () => void listeners.delete(f) });
const go = (s: string) => {
  AppState.currentState = s;
  listeners.forEach((f) => f(s));
};

function run(f: (count: () => number, stop: () => void) => void, ms = 60_000) {
  mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1_000_000 });
  AppState.currentState = 'active';
  let n = 0;
  const stop = everyWhileActive(() => n++, ms);
  try {
    f(() => n, stop);
  } finally {
    stop();
    mock.timers.reset();
  }
}

test('ekrandayken süresi gelince okur', () =>
  run((n) => {
    mock.timers.tick(59_000);
    assert.equal(n(), 0);
    mock.timers.tick(61_000);
    assert.equal(n(), 2);
  }));

test('arka planda okumaz; dönünce bir kez okur', () =>
  run((n) => {
    go('background');
    mock.timers.tick(300_000);
    assert.equal(n(), 0);
    go('active');
    assert.equal(n(), 1);
    go('active');
    assert.equal(n(), 1, 'dönüş bir kez sayılır');
  }));

test('az önce okunduysa dönüşte yeniden okumaz', () =>
  run((n) => {
    mock.timers.tick(60_000);
    go('background');
    mock.timers.tick(BACK_GAP_MS - 1);
    go('active');
    assert.equal(n(), 1);
    // iOS: a panel pulled over the app is not the background.
    go('inactive');
    mock.timers.tick(20_000);
    go('active');
    assert.equal(n(), 1);
  }));

// Ben's "Odam" line (app/(tabs)/profil.tsx OWN_ROOM_EVERY_MS): read rarely while in front, but a phone locked on Ben
// for a while still reads once on the way back, not only after the long wait.
test('seyrek okumada da dönüşte okur', () =>
  run((n) => {
    mock.timers.tick(30_000);
    go('background');
    mock.timers.tick(BACK_GAP_MS);
    go('active');
    assert.equal(n(), 1);
    mock.timers.tick(5 * 60_000 - 30_000 - BACK_GAP_MS - 1);
    assert.equal(n(), 1);
    mock.timers.tick(1);
    assert.equal(n(), 2, 'süresi gelince yine okur');
  }, 5 * 60_000));

test('durdurulunca ne okur ne dinler', () =>
  run((n, stop) => {
    stop();
    mock.timers.tick(300_000);
    go('background');
    go('active');
    assert.equal(n(), 0);
    assert.equal(listeners.size, 0);
  }));
