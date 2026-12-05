/// <reference types="node" />
// An open chat where a paid message waits for her answer (lib/live/auto-chat): only the reward's own line counts the
// seconds (useRewardLine); the chat around it (useThreadExtras) redraws when a reward or fee changes, never each second,
// so a 5-minute countdown doesn't redraw every bubble of the chat once a second. lib/live and lib/api are the real
// ones with the screen-side modules as stand-ins (tests/api-stub-hooks.mjs, tests/live-stub-hooks.mjs); React runs
// under Node (tests/react-root.mjs).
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
globalThis.fetch = (async () => new Response('{}', { status: 200 })) as typeof fetch;

const { createElement } = await import('react');
const { mount } = await import('./react-root.mjs');
const chat = await import('@/lib/live/auto-chat');

const PEER = '0f6f1c1e-0000-4000-8000-00000000c0de';
const START = Date.parse('2026-11-18T12:00:00.000Z');
const at = (ms: number) => new Date(START + ms).toISOString();
const waiting = (id: number, ms: number) => ({ id, reward: { diamonds: 240, state: 'waiting', deadline: at(ms) } });

/**
 * Lets React run what a state change scheduled (its scheduler runs on the real clock). A few turns, not one: on a busy
 * machine an effect could land after a single 60 ms wait, and the mocked second ticked before its interval existed.
 */
const quiet = async () => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 60));
};
let roots: { update: (el: unknown) => void; unmount: () => void }[] = [];

beforeEach(() => {
  chat.forgetAutoChat();
  mock.timers.enable({ apis: ['setInterval', 'Date'], now: START });
});
afterEach(async () => {
  for (const root of roots) root.unmount();
  roots = [];
  await quiet();
  mock.timers.reset();
});

test('ödül beklerken sohbet her saniye baştan çizilmez; ödül değişince bir kez çizilir', async () => {
  let renders = 0;
  let seen: unknown;
  function Thread() {
    renders++;
    seen = chat.useThreadExtras(PEER)(5);
    return null;
  }
  chat.noteThread(PEER, [waiting(5, 275_000)], at(0));
  roots.push(mount(createElement(Thread)));
  await quiet();
  const first = renders;
  assert.equal((seen as { reward?: { state: string } }).reward?.state, 'waiting');
  for (let s = 0; s < 10; s++) {
    mock.timers.tick(1_000);
    await quiet();
  }
  assert.equal(renders, first, '10 saniyede sohbet yeniden çizilmedi');
  // The server settled it: the chat shows the new state.
  chat.noteThread(PEER, [{ id: 5, reward: { diamonds: 240, state: 'won', deadline: at(275_000) } }]);
  await quiet();
  assert.equal(renders, first + 1, 'değişiklikte bir kez');
  assert.equal((seen as { reward?: { state: string } }).reward?.state, 'won');
});

test('kalan süreyi yalnız ödülün satırı sayar; süre bitince ya da ödül sonuçlanınca durur', async () => {
  let renders = 0;
  let sub: string | null = null;
  function Note({ reward }: { reward: Parameters<typeof chat.useRewardLine>[0] }) {
    renders++;
    sub = chat.useRewardLine(reward).sub;
    return null;
  }
  const r = { diamonds: 240, state: 'waiting' as const, deadline: at(3_000) };
  const root = mount(createElement(Note, { reward: r }));
  roots.push(root);
  await quiet();
  assert.match(sub ?? '', /^00:03 kaldı/);
  mock.timers.tick(1_000);
  await quiet();
  assert.match(sub ?? '', /^00:02 kaldı/, 'her saniye kendi satırı');
  mock.timers.tick(2_000);
  await quiet();
  assert.equal(sub, 'Ödül doğrulanıyor.', 'süre bitti, sunucu karar verecek');
  const after = renders;
  mock.timers.tick(10_000);
  await quiet();
  assert.equal(renders, after, 'süre bitince sayaç durur');

  // A settled reward has nothing to count.
  root.update(createElement(Note, { reward: { ...r, state: 'won' as const, deadline: at(60_000) } }));
  await quiet();
  const settled = renders;
  mock.timers.tick(5_000);
  await quiet();
  assert.equal(renders, settled, 'kazanılan ödülde sayaç yok');
});

test('sohbet ekranı: satırlar memo, dokunuşları değişmeyen bir nesneden, geri sayım ödül satırında', () => {
  const src = readFileSync(resolve(import.meta.dirname, '../src/components/chat-thread.tsx'), 'utf8');
  assert.match(src, /const DmRow = memo\(function DmRow/);
  assert.match(src, /renderItem=\{\(\{ item \}\) => \(\s*<DmRow/);
  assert.match(src, /const acts = useMemo<RowActs>\(/);
  assert.match(src, /const line = useRewardLine\(reward\)/);
  assert.match(src, /data=\{shown\}/);
});
