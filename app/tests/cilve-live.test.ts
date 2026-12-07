/// <reference types="node" />
// Cilveli Mod's reads in a busy room (lib/live/cilve): every phone in the room hears every gift and every server
// packet, so a phone's read after a gift keeps a few seconds from its last read and is spread at random (as the PK's,
// lib/live/pace pkGiftDelay), a phone in the background doesn't read for gifts (the timed read covers the way back,
// lib/live/while-active), and the read the server's { type: 'cilve' } packet asks for is spread over a second. The
// hook runs as a plain function: React's hooks and the phone's modules are stand-ins (tests/live-stub-hooks.mjs);
// lib/api is the real one, against a fake server that counts the reads.
import { register } from 'node:module';
import { afterEach, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';

register('./api-stub-hooks.mjs', import.meta.url);
register('./live-stub-hooks.mjs', { parentURL: import.meta.url, data: ['react', 'react-native', '@/lib/live'] });
process.env.EXPO_PUBLIC_API_URL = 'http://api.test';

let reads = 0;
globalThis.fetch = (async (input: string | URL | Request) => {
  if (new URL(String(input)).pathname === '/api/rooms/cilve') reads++;
  return new Response(JSON.stringify({ on: true, since: '2026-12-05T00:00:00.000Z', values: { u1: 10 }, pk: false, now: new Date().toISOString() }), { status: 200 });
}) as typeof fetch;

const { AppState } = (await import('react-native')) as unknown as { AppState: { currentState: string } };
const { useRoomCilve } = await import('@/lib/live/cilve');
const { reportSignal } = await import('@/lib/live/room-bus');
const effects = ((globalThis as { __effects?: (() => void)[] }).__effects ??= []);

/** Lets the reads' promises (lib/api, the answer's body) finish. */
async function settle() {
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
}
/** `ms` of fake time, in steps, the reads finishing after each. */
async function pass(ms: number, step = 100) {
  for (let t = 0; t < ms; t += step) {
    mock.timers.tick(step);
    await settle();
  }
}
let eventId = 0;
const gift = (roomId: string) => reportSignal(roomId, null, { type: 'gift', giftId: 'g1', count: 1, from: 'u2', to: 'u1', eventId: ++eventId });

/** The room screen with Cilveli Mod on, after its first read. */
async function enter(roomId: string) {
  // React's hooks are stand-ins here, so the hook runs once as a plain function, its effects at once.
  // eslint-disable-next-line react-hooks/rules-of-hooks
  useRoomCilve(roomId, true, '');
  await settle();
  assert.equal(reads, 1, 'girişte bir okuma');
  reads = 0;
}

beforeEach(() => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_000_000 });
  AppState.currentState = 'active';
  reads = 0;
});
afterEach(() => {
  effects.splice(0).forEach((off) => off());
  mock.timers.reset();
  mock.restoreAll();
});

test('saniyede iki hediye: telefon her hediyede değil, en çok ~4 saniyede bir okur', async () => {
  await enter('r-gifts');
  for (let i = 0; i < 20; i++) {
    gift('r-gifts');
    await pass(500);
  }
  // 10 s of gifts. Before: a read every second, on every phone in the room at once.
  assert.ok(reads >= 1 && reads <= 3, `${reads} okuma`);
});

test('sessiz bir aradan sonraki hediye en geç 1,4 saniyede okunur', async () => {
  await enter('r-quiet');
  await pass(10_000, 1_000);
  gift('r-quiet');
  await pass(1_400);
  assert.equal(reads, 1);
});

test('son okumanın hemen ardından gelen hediye: 4 saniyelik ara korunur, en geç 5 saniyede okunur', async () => {
  // The worst case docs/DURUM_LISTESI.md names (a gift right after entering, or right after the timed read): the
  // largest random spread, drawn at the entering read.
  mock.method(Math, 'random', () => 1);
  await enter('r-just-read');
  gift('r-just-read');
  await pass(4_900);
  assert.equal(reads, 0, 'son okumadan 4 saniye geçmeden yeniden okundu');
  await pass(100);
  assert.equal(reads, 1, '5 saniyede okunmadı');
});

test('arka plandaki telefon hediyeler için okumaz', async () => {
  await enter('r-away');
  AppState.currentState = 'background';
  for (let i = 0; i < 6; i++) {
    gift('r-away');
    await pass(1_000);
  }
  assert.equal(reads, 0, 'arka planda okundu');
});

test('sunucunun cilve paketi: odadaki telefonlar aynı anda değil, bir saniyeye yayılarak okur', async () => {
  await enter('r-packet');
  mock.method(Math, 'random', () => 0.9);
  reportSignal('r-packet', null, { type: 'cilve' });
  await pass(500);
  assert.equal(reads, 0, 'paket gelir gelmez okundu');
  await pass(600);
  assert.equal(reads, 1);
});
