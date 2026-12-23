/// <reference types="node" />
// Gelir and Kazanç Detayları opened as the app starts (a notification): the server answers before the phone knows whose session it is.
// That answer can't be shown, so it is asked again once the account is known, and the screen doesn't stay on its skeleton.
import { register } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';

register('./api-stub-hooks.mjs', import.meta.url);
register('./live-stub-hooks.mjs', import.meta.url, {
  data: ['react', 'expo-router', 'react-native', 'expo-notifications', '@/lib/live', '@/data/mock', '@/lib/live/catalog-live'],
});
process.env.EXPO_PUBLIC_API_URL = 'http://api.test';

let asked: string[] = [];
globalThis.fetch = (async (input: string | URL | Request) => {
  asked.push(new URL(String(input)).pathname);
  return new Response(JSON.stringify({ today: '2026-12-23', first: null, kinds: [], days: [], gifts: [], rows: [], next: null, people: [] }), { status: 200 });
}) as typeof fetch;

type Drawn<T> = { readonly value: T; draw: () => void; unmount: () => void };
const reads = await import('@/lib/live/diamond-ledger');
const { __live: live, __hooks: hooks } = globalThis as unknown as { __live: { switchTo: (id: string | null) => void }; __hooks: { mount: <T>(hook: () => T) => Drawn<T> } };
const settle = () => new Promise((done) => setTimeout(done, 10));

const screens: [string, () => { status: string }][] = [
  ['Gelir', () => reads.useLatestDiamonds()],
  ['Kazanç Detayları', () => reads.useDiamondRows({ period: 'day', day: '2026-12-23', kind: 'all' }, [], '2026-12-23')],
  ['Hediye Alım Detayı', () => reads.useDiamondGifts({ period: 'day', day: '2026-12-23', kind: 'all' }, true, [], '2026-12-23')],
];

for (const [name, hook] of screens) {
  test(`${name}: asked again once the account is known`, async () => {
    live.switchTo(null);
    asked = [];
    const s = hooks.mount(hook);
    await settle();
    s.draw();
    assert.deepEqual([s.value.status, asked.length], ['loading', 1]);
    live.switchTo('A');
    s.draw();
    await settle();
    s.draw();
    assert.deepEqual([s.value.status, asked.length], ['ready', 2]);
    s.draw();
    await settle();
    assert.equal(asked.length, 2, 'and only once');
    s.unmount();
  });
}
