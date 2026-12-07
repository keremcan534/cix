/// <reference types="node" />
// An open room poll (Anket) in a server room: the room screen holds the same poll until the server says something new,
// and the card counts its own seconds (components/room/community PollCard, lib/room-social pollAt). The hook used to
// keep the clock itself, so the whole room was drawn again every second for as long as a poll was open, on every
// phone in it (docs/DENETIM.md › Akıcılık). lib/api is the real one against a fake server; lib/live a stand-in
// (tests/api-stub-hooks.mjs, tests/live-stub-hooks.mjs); React runs under Node (tests/react-root.mjs).
import { register } from 'node:module';
import { afterEach, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';

import { livePoll, pollAt, type LivePoll } from '@/lib/room-social';
import type { ServerPoll } from '@/lib/api';

register('./api-stub-hooks.mjs', import.meta.url);
register('./live-stub-hooks.mjs', import.meta.url, { data: ['expo-crypto', 'expo-router', 'react-native', '@/lib/live'] });
process.env.EXPO_PUBLIC_API_URL = 'http://api.test';

const NOW = Date.parse('2026-12-05T20:00:00Z');
const serverPoll = (p: Partial<ServerPoll> = {}): ServerPoll => ({
  id: 5,
  room: 'room-1',
  question: 'Hangisi?',
  options: [
    { text: 'A', votes: 2 },
    { text: 'B', votes: 1 },
  ],
  total: 3,
  myVote: null,
  live: true,
  endsIn: 300,
  closed: false,
  by: { id: 'u1', name: 'Oda sahibi' },
  ...p,
});

describe('Anket kartının saati (saf)', () => {
  test('sunucunun anketi kartta, okunduğu andan geri sayar; 0 olunca kapanır', () => {
    const read = livePoll(serverPoll({ endsIn: 60 }), NOW + 60_000, NOW);
    assert.equal(read.endsAt, NOW + 60_000);
    assert.deepEqual([pollAt(read, NOW + 15_200).endsIn, pollAt(read, NOW + 15_200).closed], [45, false]);
    assert.deepEqual([pollAt(read, NOW + 60_000).endsIn, pollAt(read, NOW + 60_000).closed], [0, true]);
    assert.equal(pollAt(read, NOW), read, 'saniye değişmeyince aynı nesne');
  });

  test('kartın saati okunandan geride kalsa da süre artmaz', () => {
    const read = livePoll(serverPoll({ endsIn: 60 }), NOW + 60_000, NOW + 10_000);
    assert.equal(read.endsIn, 50);
    assert.equal(pollAt(read, NOW).endsIn, 50);
  });

  test('kapalı anket ve demonun anketi olduğu gibi kalır', () => {
    const closed = livePoll(serverPoll({ closed: true }), NOW + 60_000, NOW);
    assert.equal(pollAt(closed, NOW + 30_000), closed);
    const demo: LivePoll = { id: 'd1', question: 'Demo?', options: [{ text: 'A', votes: 0 }], myVote: null, endsIn: 30, live: true, closed: false };
    assert.equal(pollAt(demo, NOW + 30_000), demo, 'demo kendi endsIn saatini sayar');
  });
});

describe('Odadaki açık anket (canlı)', () => {
  let reads = 0;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const path = new URL(String(input)).pathname;
    if (path === '/api/rooms/poll') reads++;
    return new Response(JSON.stringify(path === '/api/rooms/poll' ? { poll: serverPoll() } : {}), { status: 200 });
  }) as typeof fetch;

  const quiet = () => new Promise((r) => setTimeout(r, 150));
  let root: { unmount: () => void } | null = null;
  beforeEach(() => {
    reads = 0;
    // The hook's timers run on the test's clock (tick); React and the fake server on the real one.
    mock.timers.enable({ apis: ['setInterval'] });
  });
  afterEach(async () => {
    root?.unmount();
    root = null;
    await quiet();
    mock.timers.reset();
  });

  test('açık anket odayı her saniye yeniden çizdirmez', async () => {
    const { createElement } = await import('react');
    const { mount } = await import('./react-root.mjs');
    const { useServerPoll } = await import('@/lib/live/room-social');
    let renders = 0;
    let shown: LivePoll | null = null;
    function Room() {
      renders++;
      shown = useServerPoll('room-1', true).poll;
      return null;
    }
    root = mount(createElement(Room));
    for (const end = Date.now() + 5_000; !shown; await new Promise((r) => setTimeout(r, 5))) {
      if (Date.now() > end) assert.fail('anket 5 saniyede okunmadı');
    }
    await quiet();
    const first = shown as LivePoll | null;
    const before = renders;
    for (let s = 0; s < 10; s++) {
      mock.timers.tick(1_000);
      await new Promise((r) => setTimeout(r, 20));
    }
    await quiet();
    assert.equal(renders, before, '10 saniyede oda yeniden çizilmedi');
    assert.equal(shown, first, 'oda aynı anketi tutar');
    assert.equal(reads, 1, 'sunucuya yeniden sorulmadı');
    assert.deepEqual([first?.endsIn, first?.closed, first?.endsAt !== undefined], [300, false, true], 'kart kendi sayar');
  });
});
