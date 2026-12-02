/// <reference types="node" />
// When the device save is written (lib/persist): after a pause, in a long run of changes every few seconds, and at
// once when the app leaves the screen.
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { mock, test } from 'node:test';

register('./api-stub-hooks.mjs', import.meta.url);
const { SAVE_DELAY_MS, SAVE_MAX_MS, clearState, flushState, loadState, preloadState, saveState, saveWhenLeaving } = await import('@/lib/persist');

const saved = () => loadState<{ n: number }>();
async function run(f: () => Promise<void>) {
  await clearState();
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  try {
    await f();
  } finally {
    mock.timers.reset();
    await clearState();
  }
}

test('kayıt değişiklik durunca bir kez, en yeni haliyle yazılır', () =>
  run(async () => {
    let built = 0;
    for (let n = 1; n <= 3; n++) {
      saveState(() => (built++, { n }));
      mock.timers.tick(1_000);
    }
    assert.equal(await saved(), null);
    mock.timers.tick(SAVE_DELAY_MS);
    assert.deepEqual(await saved(), { n: 3 });
    assert.equal(built, 1);
  }));

test('değişiklik hiç durmasa da kayıt gecikip kalmaz', () =>
  run(async () => {
    for (let t = 0; t < SAVE_MAX_MS; t += 1_000) {
      saveState(() => ({ n: t }));
      mock.timers.tick(1_000);
    }
    assert.deepEqual(await saved(), { n: SAVE_MAX_MS - 1_000 });
  }));

test('uygulama arka plana geçince bekleyen kayıt hemen yazılır, yazılmış olan yeniden yazılmaz', () =>
  run(async () => {
    const heard = new Set<(s: string) => void>();
    const stop = saveWhenLeaving({ addEventListener: (_, f) => (heard.add(f), { remove: () => void heard.delete(f) }) });
    const go = (s: string) => heard.forEach((f) => f(s));
    let built = 0;
    saveState(() => (built++, { n: 7 }));
    go('active');
    assert.equal(await saved(), null);
    go('background');
    assert.deepEqual(await saved(), { n: 7 });
    go('background');
    mock.timers.tick(SAVE_MAX_MS);
    assert.equal(built, 1);
    stop();
    assert.equal(heard.size, 0);
  }));

test('açılışta başlayan okuma bir kez kullanılır; arada yazılan ya da silinen kayıt yeniden okunur', () =>
  run(async () => {
    const write = (n: number) => (saveState(() => ({ n })), flushState());
    const under = (globalThis as unknown as { __asyncStore: Map<string, string> }).__asyncStore;
    write(1);
    await null;
    const key = [...under.keys()].find((k) => k.startsWith('similarclub:state'))!;
    preloadState();
    await null;
    under.set(key, JSON.stringify({ n: 2 }));
    assert.deepEqual(await saved(), { n: 1 }, 'açılıştaki okuma');
    assert.deepEqual(await saved(), { n: 2 }, 'sonraki okuma tazedir');
    preloadState();
    write(3);
    assert.deepEqual(await saved(), { n: 3 });
    preloadState();
    await clearState();
    assert.equal(await saved(), null);
  }));

test('silinen hesabın bekleyen kaydı geri gelmez', () =>
  run(async () => {
    saveState(() => ({ n: 1 }));
    await clearState();
    flushState();
    mock.timers.tick(SAVE_MAX_MS);
    assert.equal(await saved(), null);
  }));
