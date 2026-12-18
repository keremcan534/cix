/// <reference types="node" />
// Ben › Yayıncı Merkezi appears without restarting the app once she becomes a streamer (owners, 18 Dec 2026): the tab
// stays mounted, so its answer is read again each time it comes to the front and while it stays open
// (lib/live/auto-chat watchAutoMe).
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { mock, test } from 'node:test';
import assert from 'node:assert/strict';

register('./api-stub-hooks.mjs', import.meta.url);
register('./live-stub-hooks.mjs', import.meta.url, {
  data: ['expo-crypto', 'expo-router', 'react-native', '@/data/catalog', '@/data/mock', '@/lib/live/catalog-live', '@/lib/live/looks', '@/lib/mark-store', '@/lib/live/bag', '@/lib/live/rank'],
});
process.env.EXPO_PUBLIC_API_URL = 'http://api.test';
let tools = false;
let broken = false;
let reads = 0;
globalThis.fetch = (async (url: unknown) => {
  if (!String(url).includes('/api/auto-chat/me')) return new Response('{}', { status: 200 });
  reads++;
  return broken ? new Response('{"error":"x"}', { status: 500 }) : new Response(JSON.stringify({ tools }), { status: 200 });
}) as typeof fetch;

const { createElement } = await import('react');
const { mount } = await import('./react-root.mjs');
const chat = await import('@/lib/live/auto-chat');
const quiet = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 40));
};

test('yayıncı olunca Yayıncı Merkezi uygulama yeniden açılmadan görünür', async () => {
  mock.timers.enable({ apis: ['setInterval'] });
  let shown: boolean | undefined;
  function Ben() {
    shown = chat.useAutoMe()?.tools;
    return null;
  }
  const root = mount(createElement(Ben));
  await quiet();
  assert.equal(shown, false, 'henüz yayıncı değil');

  // Accepted into an agency; she opens Ben again (within the minute the old answer is kept).
  tools = true;
  let stop = chat.watchAutoMe();
  await quiet();
  assert.equal(shown, true, 'öne gelince yeniden okundu');
  stop();

  // A failed read keeps the last answer, and the next timed read follows while the tab stays open.
  broken = true;
  stop = chat.watchAutoMe();
  await quiet();
  assert.equal(shown, true, 'hata satırı kaldırmaz');
  broken = false;
  tools = false;
  mock.timers.tick(chat.AUTO_ME_EVERY_MS);
  await quiet();
  assert.equal(shown, false, 'ayrılınca kalkar');
  stop();
  const n = reads;
  mock.timers.tick(chat.AUTO_ME_EVERY_MS * 3);
  await quiet();
  assert.equal(reads, n, 'sekme kapanınca okumaz');
  root.unmount();
  mock.timers.reset();
});

test('Ben sekmesi öne geldikçe okur', () => {
  const src = readFileSync(resolve(import.meta.dirname, '../src/app/(tabs)/profil.tsx'), 'utf8');
  assert.match(src, /useFocusEffect\(useCallback\(\(\) => \(live \? watchAutoMe\(\) : undefined\), \[live\]\)\)/);
});
