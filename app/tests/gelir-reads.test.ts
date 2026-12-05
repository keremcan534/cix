/// <reference types="node" />
// Gelir, Yayıncı merkezi and Coins Bank read my earnings (GET /api/wallet/earnings) and withdrawals (GET
// /api/wallet/withdrawals) every 30 s only while their screen is in front and the app on screen (lib/live/while-active):
// not behind a room, nor in the background while a room keeps the app running. The same answer again doesn't wake the
// screens, and a read lib/live made itself (a diamond moved: refreshEarnings) reaches Gelir without a second one.
// lib/api is the real one against a fake server; lib/live a stand-in (tests/api-stub-hooks.mjs,
// tests/live-stub-hooks.mjs); React runs under Node (tests/react-root.mjs).
import { register } from 'node:module';
import { afterEach, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';

register('./api-stub-hooks.mjs', import.meta.url);
register('./live-stub-hooks.mjs', import.meta.url, {
  data: ['expo-crypto', 'expo-router', 'react-native', '@/lib/live', '@/data/mock', '@/lib/live/catalog-live'],
});
process.env.EXPO_PUBLIC_API_URL = 'http://api.test';

type Earnings = { diamonds: number; withdrawable: number; locked: number; lockDays: { store: number; jeton: number }; locks: unknown[] };
const EARNINGS: Earnings = { diamonds: 4200, withdrawable: 1000, locked: 3200, lockDays: { store: 7, jeton: 3 }, locks: [{ id: 1, amount: 3200, unlockAt: '2026-12-09T10:00:00Z', createdAt: '2026-12-02T10:00:00Z', channel: 'store', channelLabel: 'Google Play', gift: null, from: null }] };
const WITHDRAWALS = { withdrawals: [], withdrawable: 1000, locked: 3200, rules: { minDiamonds: 100, maxDiamonds: 100000, weeklyDiamonds: 100000, weekUsed: 0 } };
const reads = { earnings: 0, withdrawals: 0 };
globalThis.fetch = (async (input: string | URL | Request) => {
  const path = new URL(String(input)).pathname;
  if (path === '/api/wallet/earnings') reads.earnings++;
  if (path === '/api/wallet/withdrawals') reads.withdrawals++;
  return new Response(JSON.stringify(path === '/api/wallet/earnings' ? EARNINGS : path === '/api/wallet/withdrawals' ? WITHDRAWALS : {}), { status: 200 });
}) as typeof fetch;

const { createElement } = await import('react');
const { mount } = await import('./react-root.mjs');
const { AppState } = (await import('react-native')) as unknown as { AppState: { currentState: string } };
const earnings = await import('@/lib/live/earnings');
const withdraw = await import('@/lib/live/withdraw');
type Live = { switchTo: (id: string | null) => void; earnings: Set<(e: Earnings) => void> };
const live = (globalThis as unknown as { __live: Live }).__live;
const app = (globalThis as unknown as { __appState: { change: (s: string) => void } }).__appState;
const g = globalThis as unknown as { __focused?: boolean };

let renders = 0;
let shown = 0;
function Gelir() {
  renders++;
  shown = earnings.useLiveEarnings().diamonds;
  withdraw.useServerWithdrawals();
  return null;
}
const settled = () => new Promise((r) => setTimeout(r, 40));
/** Waits until both reads reached `n`, at most 5 s, then checks no more went out. */
async function readsReach(n: number, what: string) {
  for (const end = Date.now() + 5_000; reads.earnings < n || reads.withdrawals < n; await new Promise((r) => setTimeout(r, 5))) {
    if (Date.now() > end) assert.fail(`${what}: 5 saniyede ${n} okuma olmadı (${JSON.stringify(reads)})`);
  }
  await settled();
  assert.deepEqual(reads, { earnings: n, withdrawals: n }, what);
}
/** Moves the hooks' clock `ms` forward, 10 s at a time, letting each read go out. */
async function wait(ms: number) {
  for (let t = 0; t < ms; t += 10_000) {
    mock.timers.tick(10_000);
    await settled();
  }
}

let root: { update: (el: unknown) => void; unmount: () => void } | null = null;
beforeEach(() => {
  live.switchTo('A');
  reads.earnings = 0;
  reads.withdrawals = 0;
  AppState.currentState = 'active';
  g.__focused = true;
  mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1_000_000 });
});
afterEach(async () => {
  root?.unmount();
  root = null;
  await settled();
  mock.timers.reset();
  g.__focused = undefined;
});

test('ekrandayken açılışta ve 30 sn de bir okur; aynı cevap ekranı yeniden çizdirmez', async () => {
  root = mount(createElement(Gelir));
  await readsReach(1, 'açılışta');
  assert.equal(shown, 4200);
  const before = renders;
  await wait(30_000);
  await readsReach(2, '30 saniyede bir');
  await wait(30_000);
  await readsReach(3, '30 saniyede bir');
  assert.equal(renders, before, 'aynı cevap: yeniden çizilmedi');
});

test('arka planda okumaz; dönünce bir kez okur', async () => {
  root = mount(createElement(Gelir));
  await readsReach(1, 'açılışta');
  AppState.currentState = 'background';
  app.change('background');
  await wait(90_000);
  assert.deepEqual(reads, { earnings: 1, withdrawals: 1 }, 'arka planda 90 saniye: okuma yok (önce 3)');
  AppState.currentState = 'active';
  app.change('active');
  await readsReach(2, 'dönünce bir kez');
});

test('başka ekranın arkasındayken okumaz; öne gelince okur', async () => {
  root = mount(createElement(Gelir));
  await readsReach(1, 'açılışta');
  // A room opened over Gelir.
  g.__focused = false;
  root.update(createElement(Gelir));
  await settled();
  await wait(90_000);
  assert.deepEqual(reads, { earnings: 1, withdrawals: 1 }, 'arkadayken 90 saniye: okuma yok (önce 3)');
  g.__focused = true;
  root.update(createElement(Gelir));
  await readsReach(2, 'öne gelince');
});

test('elmas değişince lib/live okur; Gelir o cevabı alır, ikinci kez okumaz', async () => {
  root = mount(createElement(Gelir));
  await readsReach(1, 'açılışta');
  // A gift came: lib/live read the earnings itself (refreshEarnings) and hands its answer over.
  live.earnings.forEach((l) => l({ ...EARNINGS, diamonds: 5200, withdrawable: 2000 }));
  await settled();
  assert.equal(shown, 5200);
  assert.deepEqual(reads, { earnings: 1, withdrawals: 1 }, 'Gelir ayrıca okumadı');
});
