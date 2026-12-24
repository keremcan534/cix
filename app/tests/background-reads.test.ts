/// <reference types="node" />
// Screens that read the server every few seconds, with the app in the background and a room open: the room keeps the
// app's timers going there (modules/similar-room-service), so a read on a plain timer went on for no one: a family or
// agency chat left open read 900 times an hour. They read on lib/live/while-active: none in the background, one on the
// way back.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { resolve } from 'node:path';
import { mock, test } from 'node:test';

const g = globalThis as unknown as { __api: Record<string, unknown>; __appState: { change: (s: string) => void }; __hooks: { mount: (hook: () => unknown) => { value: unknown; unmount: () => void } } };
let reads = 0;
g.__api = { roomOwnerStats: async () => (reads++, { visitors: reads }) };
register('./live-stub-hooks.mjs', { parentURL: import.meta.url, data: ['react-native', 'react'] });
register(
  `data:text/javascript,${encodeURIComponent(`export async function resolve(s, c, next) {
    return s === '@/lib/api' ? { shortCircuit: true, url: 'data:text/javascript,export const roomOwnerStats = (id) => globalThis.__api.roomOwnerStats(id);' } : next(s, c);
  }`)}`,
);
const { AppState } = (await import('react-native')) as unknown as { AppState: { currentState: string } };
const { useOwnerStats } = await import('@/lib/live/owner-stats');
const go = (s: string) => {
  AppState.currentState = s;
  g.__appState.change(s);
};

test('oda sahibi merkezi: açıkken 20 saniyede bir okur, arka planda okumaz, dönünce bir kez okur', () => {
  mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1_000_000 });
  const card = g.__hooks.mount(() => useOwnerStats('oda', true));
  try {
    assert.equal(reads, 1, 'açılışta');
    mock.timers.tick(60_000);
    assert.equal(reads, 4);
    go('background');
    mock.timers.tick(10 * 60_000);
    assert.equal(reads, 4, 'arka planda okuma yok');
    go('active');
    assert.equal(reads, 5, 'dönüşte bir kez');
    mock.timers.tick(20_000);
    assert.equal(reads, 6);
  } finally {
    card.unmount();
    mock.timers.reset();
  }
});

// Screens can't be drawn here (no React Native): their source must not go back to a plain timer for these reads.
const src = (p: string) => readFileSync(resolve(import.meta.dirname, '../src', p), 'utf8');
for (const [file, reads] of [
  ['components/agency-chat-live.tsx', ['everyWhileActive(() => void pull(), CHAT_MS)', 'everyWhileActive(() => void pull(), MEMBERS_MS)']],
  ['app/sohbet/[id].tsx', ['everyWhileActive(read, CHAT_ROOM_EVERY_MS)']],
  ['lib/live/api-games.ts', ['everyWhileActive(read, 60_000)']],
] as const) {
  test(`${file}: süreli okuması arka planda durur`, () => {
    const text = src(file);
    for (const r of reads) assert.ok(text.includes(r), r);
    assert.match(text, /everyWhileActive\(/);
    assert.doesNotMatch(text, /setInterval\((read|pull|load)\b/);
  });
}
test('components/family-chat-live.tsx: 4 saniyelik okuması arka planda durur', () => {
  assert.match(src('components/family-chat-live.tsx'), /everyWhileActive\(\(\) => \{[\s\S]{0,400}void pullAfter\(\);\s+\}, 4_000\);/);
});
