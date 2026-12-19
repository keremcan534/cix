/// <reference types="node" />
// The room menu's Oyunlar (lib/live/api-games useGamesShown). Owners, 19 Dec 2026 (iPhone): the button was missing in
// the room. The list read at start was emptied when the first answer named the account, and a screen already open never
// read it again; nor after a failed read.
import { register } from 'node:module';
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';

register('./api-stub-hooks.mjs', import.meta.url);
register('./live-stub-hooks.mjs', import.meta.url, { data: ['react-native', '@/lib/live', '@/lib/live/catalog-live'] });
process.env.EXPO_PUBLIC_API_URL = 'http://api.test';

const GAME = { id: 'balik', name: 'Balık', icon: null, category: 'slot', provider: 'P', orientation: 'portrait', chance: true, money: true, needLevel: 0, locked: false };
let answer: () => Promise<Response> | Response = () => new Response('{}');
let reads = 0;
const list = (games: unknown[]) => new Response(JSON.stringify({ games, gameCoins: 0, coins: 0 }), { status: 200 });
globalThis.fetch = (async (input: string | URL | Request) => {
  const path = new URL(String(input)).pathname;
  if (path === '/api/config') return new Response(JSON.stringify({ games: true }), { status: 200 });
  if (path !== '/api/games') return new Response('{}', { status: 200 });
  reads++;
  return answer();
}) as typeof fetch;

const { createElement } = await import('react');
const { mount } = await import('./react-root.mjs');
const { refreshRemoteConfig } = await import('@/lib/remote-control');
const games = await import('@/lib/live/api-games');
const live = (globalThis as unknown as { __live: { switchTo: (id: string | null) => void } }).__live;
await refreshRemoteConfig(true);
// In the background the config isn't read every minute: the timer would keep the test running.
(globalThis as unknown as { __appState: { change: (state: string) => void } }).__appState.change('background');

let shown = false;
function Room() {
  shown = games.useGamesShown();
  return null;
}
let root: ReturnType<typeof mount>;
async function until(ok: () => boolean, what: string) {
  for (const end = Date.now() + 5_000; !ok(); await new Promise((r) => setTimeout(r, 5))) assert.ok(Date.now() < end, what);
}
const quiet = () => new Promise((r) => setTimeout(r, 100));

beforeEach(async () => {
  live.switchTo(null);
  await quiet();
  reads = 0;
  shown = false;
  answer = () => list([GAME]);
  root = mount(createElement(Room));
});
afterEach(() => root.unmount());

test('the account is named after the list was read: the open room reads it again', async () => {
  await until(() => shown, 'first read');
  live.switchTo('A');
  await until(() => reads === 2 && shown, 'read again for the account');
  await quiet();
  assert.equal(reads, 2);
});

test('an answer still on its way for the account before is not shown', async () => {
  await until(() => shown, 'first read');
  let late: (r: Response) => void = () => {};
  answer = () => new Promise<Response>((done) => (late = done));
  live.switchTo('A');
  await until(() => reads === 2, 'reading for A');
  answer = () => list([]);
  live.switchTo('B');
  await until(() => reads === 3, 'reading for B');
  late(list([GAME]));
  await quiet();
  assert.equal(shown, false);
});

test('signed out: emptied, nothing read', async () => {
  live.switchTo('A');
  await until(() => shown, 'read');
  await quiet();
  const before = reads;
  live.switchTo(null);
  await quiet();
  assert.equal(shown, false);
  assert.equal(reads, before);
});
