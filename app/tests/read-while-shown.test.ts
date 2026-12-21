/// <reference types="node" />
// Ben's Takipçiler, Takip, Arkadaşlar and Ziyaretçiler stayed "–" on iPhone now and then (owners, 20 Dec 2026): the one
// read on focus failed (the first requests after coming back from the background can) and nothing read again while
// the tab stayed in front. lib/live/while-active readWhileShown: tried again after 2, 5 and 15 s while nothing came,
// stopped when it came or the screen went, and read once more each time the app comes back.
import { register } from 'node:module';
import { afterEach, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';

register('./live-stub-hooks.mjs', import.meta.url, { data: ['react-native'] });

const { RETRY_MS, readWhileShown } = await import('@/lib/live/while-active');
const app = (globalThis as unknown as { __appState: { change: (s: string) => void } }).__appState;
const { AppState } = (await import('react-native')) as unknown as { AppState: { currentState: string } };

let reads = 0;
let fails = 0;
let got = false;
const read = async () => {
  reads++;
  if (fails > 0) {
    fails--;
    throw new Error('ağ yok');
  }
  got = true;
};
const settle = () => new Promise((r) => setImmediate(r));
async function tick(ms: number) {
  mock.timers.tick(ms);
  await settle();
  await settle();
}

beforeEach(async () => {
  [reads, fails, got] = [0, 0, false];
  AppState.currentState = 'active';
  mock.timers.enable({ apis: ['setTimeout'] });
});
afterEach(() => mock.timers.reset());

test('ilk okuma tutmazsa 2, 5 ve 15 sn sonra yeniden dener, gelince durur', async () => {
  assert.deepEqual(RETRY_MS, [2_000, 5_000, 15_000]);
  fails = 2;
  const stop = readWhileShown(read, () => got);
  await settle();
  assert.equal(reads, 1);
  await tick(1_999);
  assert.equal(reads, 1);
  await tick(1);
  assert.equal(reads, 2);
  await tick(5_000);
  assert.equal(reads, 3);
  assert.ok(got);
  await tick(60_000);
  assert.equal(reads, 3, 'gelince bir daha okumaz');
  stop();
});

test('hiç gelmezse üç denemeden sonra bırakır; ekran kapanınca deneme kalmaz', async () => {
  fails = 99;
  const stop = readWhileShown(read, () => got);
  await settle();
  for (const ms of RETRY_MS) await tick(ms);
  assert.equal(reads, 4);
  await tick(120_000);
  assert.equal(reads, 4);
  stop();
  fails = 99;
  reads = 0;
  const stop2 = readWhileShown(read, () => got);
  await settle();
  stop2();
  await tick(60_000);
  assert.equal(reads, 1, 'sekmeden çıkınca yeniden denemez');
});

test('uygulama arka plandan dönünce bir kez daha okur; ekran kapandıysa okumaz', async () => {
  const stop = readWhileShown(read, () => got);
  await settle();
  assert.equal(reads, 1);
  AppState.currentState = 'background';
  app.change('background');
  AppState.currentState = 'active';
  app.change('active');
  await settle();
  assert.equal(reads, 2);
  app.change('inactive');
  app.change('active');
  await settle();
  assert.equal(reads, 2, 'bildirim perdesi çekilip bırakılınca okumaz');
  stop();
  app.change('background');
  app.change('active');
  await settle();
  assert.equal(reads, 2);
});
