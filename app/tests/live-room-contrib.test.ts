/// <reference types="node" />
// A server room's top bar and its Katkı sıralaması read the same list (lib/live/room-contrib, GET /api/rooms/contrib,
// Cömertlik today): the bar draws the room again only when its three change, and the open board's reads of that list
// never change what the bar shows behind the room's back (docs/DENETIM.md › Akıcılık, 5 Aralık 2026). The hooks run
// without a screen (tests/live-stub-hooks.mjs: a small hook runner and timed reads the test runs); lib/api is the real
// one against a fake server (tests/api-stub-hooks.mjs).
import { register } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';

register('./api-stub-hooks.mjs', import.meta.url);
register('./live-stub-hooks.mjs', import.meta.url, { data: ['react', '@/lib/live', '@/lib/live/while-active'] });
process.env.EXPO_PUBLIC_API_URL = 'http://api.test';

type Row = { rank: number; user: { id: string; name: string; avatarUrl: string | null }; score: number };
type Drawn<T> = { readonly value: T; readonly draws: number; draw: () => void; unmount: () => void };

// The server's Cömertlik today, as the test sets it: first place first.
let today: Row[] = [];
const order = (...ids: string[]) => {
  today = ids.map((id, i) => ({ rank: i + 1, user: { id, name: id.toUpperCase(), avatarUrl: null }, score: 1000 - i * 100 }));
};
globalThis.fetch = (async (input: string | URL | Request) => {
  const url = new URL(String(input));
  assert.equal(url.pathname, '/api/rooms/contrib');
  assert.equal(url.searchParams.get('side'), 'sent');
  assert.equal(url.searchParams.get('period'), 'day');
  return new Response(JSON.stringify({ rows: today, me: { rank: null, score: 0 }, since: '2026-12-05T00:00:00.000Z' }), { status: 200 });
}) as typeof fetch;

const { useRoomContrib, useRoomTop } = await import('@/lib/live/room-contrib');
const { mount } = (globalThis as unknown as { __hooks: { mount: <T>(hook: () => T) => Drawn<T> } }).__hooks;
const timed = (globalThis as unknown as { __timedReads: { run: (ms: number) => void } }).__timedReads;
/** The bar's read every minute. */
const minute = async () => {
  timed.run(60_000);
  await settle();
};
const settle = () => new Promise((done) => setTimeout(done, 10));
const board = (roomId: string) => mount(() => useRoomContrib(roomId, 'sent', 'day', true).board?.rows.map((r) => r.uid) ?? null);

test('üst çubuk: oda yalnız ilk üç (ya da görünüşleri) değişince çizilir', async () => {
  order('x', 'y', 'z', 'w');
  const bar = mount(() => useRoomTop('oda-1', true));
  await settle();
  assert.deepEqual(bar.value, ['x', 'y', 'z']);
  const drawn = bar.draws;
  // Nothing moved, then only the fourth place: the reads draw nothing.
  await minute();
  order('x', 'y', 'z', 'v');
  await minute();
  assert.equal(bar.draws, drawn);
  // The second and third swap: one draw, with the new order.
  order('x', 'z', 'y', 'v');
  await minute();
  assert.equal(bar.draws, drawn + 1);
  assert.deepEqual(bar.value, ['x', 'z', 'y']);
  bar.unmount();
});

test('üst çubuk: açık Katkı sıralamasının okuması çubuğun gösterdiğini değiştirmez; çubuğun sonraki okuması doğru sırayı bırakır', async () => {
  order('x', 'y');
  const bar = mount(() => useRoomTop('oda-2', true));
  await settle();
  assert.deepEqual(bar.value, ['x', 'y']);
  // Y passes X, and the board opens on Cömertlik today before the bar's next minute: it shows the new order.
  order('y', 'x');
  const open = board('oda-2');
  await settle();
  assert.deepEqual(open.value, ['y', 'x']);
  // The room draws for something else (the board closing): the bar still shows what it read itself.
  open.unmount();
  bar.draw();
  assert.deepEqual(bar.value, ['x', 'y']);
  // X is back on top by the bar's next read: the same as its last, nothing to draw, and the bar shows the right order.
  // (On the board's copy the room above had drawn Y first, and this read left it there.)
  order('x', 'y');
  const drawn = bar.draws;
  await minute();
  assert.equal(bar.draws, drawn);
  assert.deepEqual(bar.value, ['x', 'y']);
  // Y passes X for real: the bar's read draws it.
  order('y', 'x');
  await minute();
  assert.equal(bar.draws, drawn + 1);
  assert.deepEqual(bar.value, ['y', 'x']);
  bar.unmount();
});

test('Katkı sıralaması: Cömertlik bugün, çubuğun okuduğu listeyle hemen açılır; kendi okumasıyla yenilenir', async () => {
  order('x', 'y');
  const bar = mount(() => useRoomTop('oda-3', true));
  await settle();
  order('y', 'x');
  const open = board('oda-3');
  // Its first draw, before its own read comes back: the bar's list, not an empty sheet.
  assert.deepEqual(open.value, ['x', 'y']);
  await settle();
  assert.deepEqual(open.value, ['y', 'x']);
  open.unmount();
  bar.unmount();
});

test('üst çubuk: başka bir odaya geçince ilk okuma odayı çizer, önceki odanın üçü aynı görünse de', async () => {
  // An earlier visit to oda-5 left X on its bar (lists are kept for the run).
  order('x');
  const earlier = mount(() => useRoomTop('oda-5', true));
  await settle();
  earlier.unmount();
  // Now in oda-4, where nobody gave yet; then on to oda-5, where nobody has today either: the same (empty) three as
  // oda-4's, but oda-5's bar still showed X from before, so its first read must draw the room.
  order();
  let roomId = 'oda-4';
  const bar = mount(() => useRoomTop(roomId, true));
  await settle();
  assert.deepEqual(bar.value, []);
  roomId = 'oda-5';
  bar.draw();
  assert.deepEqual(bar.value, ['x']);
  await settle();
  assert.deepEqual(bar.value, []);
  bar.unmount();
});
