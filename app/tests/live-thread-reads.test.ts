/// <reference types="node" />
// An open chat with a real person (lib/live/messages useLiveThread, syncThread): read again the moment the live line
// says something changed in it, and on its own every 30 s while the line is open (every 3 s while it is down); never
// more than one read of the same chat waiting its turn; and its bookkeeping on the phone ("seen", hidden ids) written
// only when it changed. It used to read every 3 s whatever the line said, write the phone's storage each time, and
// pile up a read every 3 s while the server was slow. lib/api is the real one against a fake server; lib/live and the
// live line are stand-ins (tests/api-stub-hooks.mjs, tests/live-stub-hooks.mjs); React runs under Node.
import { register } from 'node:module';
import { afterEach, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';

register('./api-stub-hooks.mjs', import.meta.url);
register('./live-stub-hooks.mjs', import.meta.url, { data: ['expo-crypto', 'expo-router', 'react-native', '@/lib/live', '@/lib/live/live-line'] });
process.env.EXPO_PUBLIC_API_URL = 'http://api.test';

const PEER = '11111111-2222-4333-8444-555555555555';
type Row = { id: number; from: string; to: string; text: string; at: string };
const row = (id: number): Row => ({ id, from: PEER, to: 'A', text: `mesaj ${id}`, at: '2026-12-05T20:00:00Z' });
let rows: Row[] = [];
let reads = 0;
let hold: Promise<void> | null = null;
globalThis.fetch = (async (input: string | URL | Request) => {
  if (new URL(String(input)).pathname !== '/api/messages') return new Response('{}', { status: 200 });
  reads++;
  if (hold) await hold;
  return new Response(JSON.stringify({ messages: rows }), { status: 200 });
}) as typeof fetch;

type Storage = { multiSet: (pairs: [string, string][]) => Promise<void> };
const storage = (await import('@react-native-async-storage/async-storage')).default as unknown as Storage;
let writes = 0;
const multiSet = storage.multiSet;
storage.multiSet = async (pairs) => (writes++, multiSet(pairs));

const { createElement } = await import('react');
const { mount } = await import('./react-root.mjs');
const messages = await import('@/lib/live/messages');
const persist = await import('@/lib/persist');
/** The store saved its chats (its effect after a change), and the write is done. */
const storeSaved = async (state: unknown = {}) => (persist.saveState(() => state), persist.flushState(), await settled());
const line = (globalThis as unknown as { __line: { open: boolean; emit: (e: Record<string, unknown>) => void } }).__line;
const inbox = { importDms: () => {} };
const settled = () => new Promise((r) => setTimeout(r, 40));
/** Waits until `n` reads of the chat went out, at most 5 s, then checks no more did. */
async function readsReach(n: number, what: string) {
  for (const end = Date.now() + 5_000; reads < n; await new Promise((r) => setTimeout(r, 5))) {
    if (Date.now() > end) assert.fail(`${what}: 5 saniyede ${n} okuma olmadı (${reads})`);
  }
  await settled();
  assert.equal(reads, n, what);
}

beforeEach(() => {
  messages.forgetSeen();
  rows = [row(10)];
  reads = 0;
  writes = 0;
  hold = null;
  line.open = true;
});

describe('Açık sohbetin telefondaki kaydı', () => {
  test('değişmeyen sohbet telefona yeniden yazılmaz', async () => {
    await messages.syncThread(PEER, inbox);
    assert.equal(writes, 0, '"görüldü" sohbetin kaydını bekler');
    await storeSaved();
    assert.equal(writes, 1, 'ilk okuma "görüldü"yü taşır');
    await messages.syncThread(PEER, inbox);
    await messages.syncThread(PEER, inbox);
    await storeSaved();
    assert.equal(writes, 1, 'yeni bir şey yok: yazılmaz');
    rows = [row(11), row(10)];
    await messages.syncThread(PEER, inbox);
    await storeSaved();
    assert.equal(writes, 2, 'yeni mesaj yazılır');
  });

  test('mesaj kaydedilmeden ekran yeniden kurulursa mesaj yeniden gelir (bildirime dokunma, 19 Ara 2026)', async () => {
    const after: number[] = [];
    const box = { importDms: (_u: string, _d: readonly unknown[], s: { after: number }) => void after.push(s.after) };
    await messages.syncThread(PEER, box);
    await storeSaved();
    // Arka planda gelen mesaj: okundu ama sohbetin kaydı yazılmadı.
    rows = [row(11), row(10)];
    await messages.syncThread(PEER, box);
    messages.restartSeen();
    await messages.syncThread(PEER, box);
    assert.deepEqual(after, [0, 10, 10], '11 hâlâ yeni sayılır');
  });

  test('ekran yeniden kurulurken bekleyen kayıt önce yazılır, sonra okunur', async () => {
    persist.saveState(() => ({ coins: 7 }));
    await persist.settleSave();
    assert.deepEqual(await persist.loadState(), { coins: 7 });
  });

  test('silme, gizlenecek yeni bir şey yoksa yazmaz', async () => {
    await messages.syncThread(PEER, inbox);
    writes = 0;
    await messages.hideDms(PEER, [undefined]);
    assert.equal(writes, 0, 'sunucunun bilmediği mesaj: gizlenecek bir şey yok');
    // A settled one is kept too (2 Jan 2027): the older pages would bring it back.
    await messages.hideDms(PEER, [10, undefined]);
    assert.equal(writes, 1);
    await messages.hideDms(PEER, [10]);
    assert.equal(writes, 1, 'zaten gizli');
    await messages.hideDms(PEER, [12]);
    assert.equal(writes, 2);
    await messages.hideDms(PEER, [12]);
    assert.equal(writes, 2, 'zaten gizli');
  });

  test('sunucu yavaşken aynı sohbet için sırada en fazla bir okuma bekler', async () => {
    let release = () => {};
    hold = new Promise<void>((r) => (release = r));
    const all = [messages.syncThread(PEER, inbox)];
    await settled();
    assert.equal(reads, 1, 'ilk okuma yolda');
    // Every 3 s while the server answers late, for 12 s.
    for (let i = 0; i < 4; i++) all.push(messages.syncThread(PEER, inbox));
    hold = null;
    release();
    await Promise.all(all);
    assert.equal(reads, 2, 'yoldakinden sonra bir okuma daha, fazlası yok');
  });
});

describe('Açık sohbet ne zaman okunur', () => {
  let root: { unmount: () => void } | null = null;
  beforeEach(() => mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1_000_000 }));
  afterEach(async () => {
    root?.unmount();
    root = null;
    await settled();
    mock.timers.reset();
  });
  function Chat() {
    messages.useLiveThread(PEER, inbox);
    return null;
  }
  /** Moves the hook's clock `ms` forward, 3 s at a time, letting each read go out. */
  async function wait(ms: number) {
    for (let t = 0; t < ms; t += 3_000) {
      mock.timers.tick(3_000);
      await settled();
    }
  }

  test('hat açıkken: açılışta, hattın her haberinde ve 30 sn de bir', async () => {
    root = mount(createElement(Chat));
    await readsReach(1, 'açılışta');
    await wait(27_000);
    assert.equal(reads, 1, 'hat açık: 27 saniyede okuma yok (önce 9)');
    await wait(3_000);
    await readsReach(2, '30 saniyede bir');
    line.emit({ type: 'message', from: PEER });
    await readsReach(3, 'bu kişinin mesajı hemen');
    line.emit({ type: 'message', from: '99999999-2222-4333-8444-555555555555' });
    await settled();
    assert.equal(reads, 3, 'başka birinin mesajı bu sohbeti okutmaz');
    line.emit({ type: 'message_reward', from: 'A', to: PEER });
    await readsReach(4, 'mesaj ödülü');
    line.emit({ type: 'follow', from: PEER });
    await readsReach(5, 'takip satırı');
    line.emit({ type: 'reconnected' });
    await readsReach(6, 'hat geri geldi');
    await wait(27_000);
    assert.equal(reads, 6, 'sayaç son okumadan başlar');
  });

  test('hat düşükken 3 sn de bir okur', async () => {
    line.open = false;
    root = mount(createElement(Chat));
    await readsReach(1, 'açılışta');
    await wait(9_000);
    await readsReach(4, '9 saniyede üç okuma daha');
  });
});
