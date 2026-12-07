/// <reference types="node" />
// Sıralama reads the room list only on its Odalar board (lib/live useServerRooms `on`): the other four boards don't
// show it, and the list is read every 6 s while it is on (GET /api/rooms, a hot path on the server: docs/YUK_TESTI.md).
// lib/live and lib/api are the real ones against a fake server, with the screen-side modules as stand-ins
// (tests/api-stub-hooks.mjs, tests/live-stub-hooks.mjs); React runs under Node (tests/react-root.mjs).
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';

register('./api-stub-hooks.mjs', import.meta.url);
register('./live-stub-hooks.mjs', import.meta.url, {
  data: ['expo-crypto', 'expo-router', 'react-native', '@/data/catalog', '@/data/mock', '@/lib/live/catalog-live', '@/lib/live/looks', '@/lib/mark-store', '@/lib/live/bag', '@/lib/live/rank'],
});
process.env.EXPO_PUBLIC_API_URL = 'http://api.test';

let reads = 0;
globalThis.fetch = (async (input: string | URL | Request) => {
  if (new URL(String(input)).pathname === '/api/rooms') reads++;
  return new Response(JSON.stringify({ rooms: [] }), { status: 200 });
}) as typeof fetch;

const { createElement } = await import('react');
const { mount } = await import('./react-root.mjs');
const live = await import('@/lib/live');

/** A screen that shows the room list when `on` (no flag: as every other screen asks for it). */
function Probe({ on }: { on?: boolean }) {
  live.useServerRooms(on);
  return null;
}
const draw = (on?: boolean) => createElement(Probe, on === undefined ? {} : { on });
let roots: { update: (el: unknown) => void; unmount: () => void }[] = [];
const show = (on?: boolean) => {
  const root = mount(draw(on));
  roots.push(root);
  return root;
};
/** Lets React run its effects and anything they started reach the fake server (none should, where this is used). */
const quiet = () => new Promise((r) => setTimeout(r, 150));
/** Waits until `n` reads went out (the answers are real promises; a busy machine may take a while), at most 5 s. */
async function readsReach(n: number, what: string) {
  for (const end = Date.now() + 5_000; reads < n; await new Promise((r) => setTimeout(r, 5))) {
    if (Date.now() > end) assert.fail(`${what}: 5 saniyede ${n} okuma olmadı (${reads})`);
  }
  await quiet();
  assert.equal(reads, n, what);
}

beforeEach(() => {
  reads = 0;
  // The 6-second interval runs on the test's clock (tick); everything else on the real one.
  mock.timers.enable({ apis: ['setInterval'] });
});
afterEach(async () => {
  for (const root of roots) root.unmount();
  roots = [];
  await quiet();
  mock.timers.reset();
});

test('kapalıyken oda listesi hiç okunmaz: ne açılışta ne 6 saniyede bir', async () => {
  show(false);
  await quiet();
  mock.timers.tick(60_000);
  await quiet();
  assert.equal(reads, 0, 'bir dakikada hiç GET /api/rooms yok');
});

test('açıkken açılışta ve 6 saniyede bir okunur; kapanınca durur, açılınca hemen okur', async () => {
  const root = show(true);
  await readsReach(1, 'açılışta bir kez');
  mock.timers.tick(6_000);
  await readsReach(2, '6 saniye sonra bir kez daha');
  root.update(draw(false));
  await quiet();
  mock.timers.tick(30_000);
  await quiet();
  assert.equal(reads, 2, 'kapanınca okuma durur');
  root.update(draw(true));
  await readsReach(3, 'yeniden açılınca hemen okur');
  root.unmount();
  await quiet();
  mock.timers.tick(30_000);
  await quiet();
  assert.equal(reads, 3, 'ekran kapanınca okuma durur');
});

test('bayraksız çağıran ekranlar (Odalar, Ben) eskisi gibi okur', async () => {
  show();
  await readsReach(1, 'açılışta');
  mock.timers.tick(12_000);
  await readsReach(3, '12 saniyede iki kez daha');
});

test('Sıralama oda listesini yalnız Odalar panosunda ister', () => {
  const screen = readFileSync(resolve(import.meta.dirname, '../src/app/siralama.tsx'), 'utf8');
  assert.match(screen, /useServerRooms\(live && board === 'oda'\)/);
  assert.equal(screen.match(/useServerRooms\(/g)?.length, 1, 'başka bir yerde bayraksız okunmaz');
});
