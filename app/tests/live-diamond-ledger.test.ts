/// <reference types="node" />
// Kazanç Detayları's reads (lib/live/diamond-ledger) against a fake server: which address is asked, a page after the last one, the
// first page read again under a scrolled list, a failed read, and another account on the same phone, who sees nothing of the last.
import { register } from 'node:module';
import { beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';

register('./api-stub-hooks.mjs', import.meta.url);
register('./live-stub-hooks.mjs', import.meta.url, {
  data: ['expo-router', 'react-native', 'expo-notifications', '@/lib/live', '@/data/mock', '@/lib/live/catalog-live'],
});
process.env.EXPO_PUBLIC_API_URL = 'http://api.test';

type Reply = { status?: number; body?: unknown } | Promise<{ status?: number; body?: unknown }>;
const { createElement } = await import('react');
const serverRenderer = 'react-dom/server';
const { renderToString } = (await import(serverRenderer)) as { renderToString: (el: ReturnType<typeof createElement>) => string };

let asked: string[] = [];
let route: (path: string) => Reply = () => ({ body: {} });
globalThis.fetch = (async (input: string | URL | Request) => {
  const u = new URL(String(input));
  asked.push(u.pathname + decodeURIComponent(u.search));
  const r = await route(u.pathname + u.search);
  return new Response(JSON.stringify(r.body ?? {}), { status: r.status ?? 200 });
}) as typeof fetch;

const reads = await import('@/lib/live/diamond-ledger');
const live = (globalThis as unknown as { __live: { switchTo: (id: string | null) => void } }).__live;

const Q = { period: 'day' as const, day: '2026-12-23', kind: 'all' };
const row = (id: number, from: string | null = 'u1') => ({ id, kind: 'gift', title: 'Gül', amount: 10, balance: 100, at: '2026-12-23T09:00:00.000Z', from, code: `r${id}`, gift: { id: null, name: 'Gül', count: 1 } });
const page = (ids: number[], next: number | null, more: object = {}) => ({ period: 'day', start: '2026-12-23', end: '2026-12-23', today: '2026-12-23', first: '2026-12-01', kinds: [{ key: 'gift', group: 'in', label: 'Hediyeler', in: 90, out: 0, n: 9 }], days: [], rows: ids.map((id) => row(id)), next, people: [], ...more });

/** What the screen would show right now (nothing is read). */
function screen(q: Parameters<typeof reads.useDiamondRows>[0] = Q) {
  let out: ReturnType<typeof reads.useDiamondRows> | null = null;
  renderToString(createElement(() => ((out = reads.useDiamondRows(q, [], '2026-12-23')), null)));
  return out! as ReturnType<typeof reads.useDiamondRows>;
}
const ids = () => screen().rows.map((r) => r.id);

beforeEach(() => {
  asked = [];
  route = () => ({ body: {} });
  live.switchTo(null);
  live.switchTo('A');
});

describe('Elmas kayıtlarını okuma', () => {
  test('nothing says "yok" before the answer; then the rows and the next page', async () => {
    assert.deepEqual([screen().status, screen().page], ['loading', null]);
    route = (p) => ({ body: p.includes('before=') ? { rows: [row(6), row(5, 'A')], next: null, people: [] } : page([9, 8, 7], 7) });
    await reads.loadRows(Q);
    assert.deepEqual([screen().status, ids()], ['ready', [9, 8, 7]]);
    await reads.loadMore(Q);
    assert.deepEqual(ids(), [9, 8, 7, 6, 5]);
    assert.equal(screen().rows.at(-1)!.from, 'me', 'the app’s own name for the person');
    await reads.loadMore(Q);
    assert.deepEqual(asked, ['/api/ledger/diamonds?period=day&date=2026-12-23&kind=all', '/api/ledger/diamonds?period=day&date=2026-12-23&kind=all&before=7'], 'nothing is asked after the last page');
  });

  test('two scrolls at once ask for the page once', async () => {
    route = (p) => ({ body: p.includes('before=') ? { rows: [row(6)], next: null, people: [] } : page([9, 8, 7], 7) });
    await reads.loadRows(Q);
    await Promise.all([reads.loadMore(Q), reads.loadMore(Q)]);
    assert.equal(asked.length, 2);
    assert.deepEqual(ids(), [9, 8, 7, 6]);
  });

  test('read again under a scrolled list: new rows on top, the rest and its next page stay', async () => {
    let first = page([9, 8, 7], 7);
    route = (p) => ({ body: p.includes('before=7') ? { rows: [row(6), row(5), row(4)], next: 4, people: [] } : p.includes('before=4') ? { rows: [row(3)], next: null, people: [] } : first });
    await reads.loadRows(Q);
    await reads.loadMore(Q);
    first = page([10, 9, 8], 8);
    await reads.loadRows(Q);
    assert.deepEqual(ids(), [10, 9, 8, 7, 6, 5, 4]);
    await reads.loadMore(Q);
    assert.deepEqual(ids(), [10, 9, 8, 7, 6, 5, 4, 3]);
    first = page([90, 89, 88], 88);
    await reads.loadRows(Q);
    assert.deepEqual([ids(), screen().next], [[90, 89, 88], 88], 'too much is new: it starts over');
  });

  test('a failed read shows the error, or the last rows with it; a failed page can be asked again', async () => {
    route = () => ({ status: 500, body: { error: 'olmadı' } });
    await reads.loadRows(Q);
    assert.deepEqual([screen().status, screen().page], ['error', null]);
    route = () => ({ body: page([9, 8], 8) });
    await reads.loadRows(Q);
    route = () => ({ status: 500, body: { error: 'olmadı' } });
    await reads.loadMore(Q);
    assert.equal(screen().more, 'error');
    await reads.loadRows(Q);
    assert.deepEqual([screen().status, !!screen().error, ids()], ['ready', true, [9, 8]]);
    route = () => ({ body: { rows: [row(7)], next: null, people: [] } });
    await reads.loadMore(Q);
    assert.deepEqual([ids(), screen().more], [[9, 8, 7], 'idle']);
  });

  test('another filter of the same period has its totals at once; one gift’s page leaves them alone', async () => {
    route = () => ({ body: page([9], null) });
    await reads.loadRows(Q);
    const other = screen({ ...Q, kind: 'message' });
    assert.deepEqual([other.status, other.frame?.kinds[0].in], ['loading', 90]);
    route = () => ({ body: page([9], null, { kinds: [], senders: [{ id: 'A', count: 1, total: 10 }], senderCount: 1 }) });
    await reads.loadRows({ ...Q, kind: 'gift', gift: 'Gül & Papatya' });
    assert.equal(asked.at(-1), '/api/ledger/diamonds?period=day&date=2026-12-23&kind=gift&gift=Gül & Papatya');
    assert.equal(screen({ ...Q, kind: 'gift', gift: 'Gül & Papatya' }).page?.senders?.[0].id, 'me');
    assert.equal(screen().frame?.kinds.length, 1);
  });

  test('a line of Gelir kaynakları opens on its own rows, and leaves the filters’ totals alone', async () => {
    route = () => ({ body: page([9], 9, { senders: [{ id: 'u1', count: 3, total: 10, n: 1 }], senderCount: 1 }) });
    const q = { period: 'all' as const, day: '2026-12-23', kind: 'all', source: 'room' };
    await reads.loadRows(q);
    await reads.loadMore(q);
    assert.deepEqual(asked, ['/api/ledger/diamonds?period=all&date=2026-12-23&kind=all&source=room', '/api/ledger/diamonds?period=all&date=2026-12-23&kind=all&source=room&before=9']);
    assert.deepEqual([screen(q).status, screen(q).page?.senderCount, screen({ ...q, source: undefined }).status, screen(q).last], ['ready', 1, 'loading', null]);
  });

  test('another account sees nothing of the last one, not even an answer that comes late', async () => {
    route = () => ({ body: page([9, 8], 8) });
    await reads.loadRows(Q);
    let answer!: (r: { body: unknown }) => void;
    route = () => new Promise((res) => (answer = res));
    const late = [reads.loadRows(Q), reads.loadMore(Q)];
    await new Promise((r) => setTimeout(r));
    live.switchTo('B');
    assert.deepEqual([screen().status, ids(), screen().last], ['loading', [], null]);
    answer({ body: page([9, 8], 8) });
    await Promise.race([Promise.all(late), new Promise((r) => setTimeout(r, 20))]);
    assert.deepEqual([screen().status, ids()], ['loading', []]);
  });
});
