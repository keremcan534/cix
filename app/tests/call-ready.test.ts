/// <reference types="node" />
// A call cut for the payer's coins and what follows it (lib/live/call-ready, lib/live/one-on-one): the end screen's
// words, the cut call kept for a day for its own account only, the server asked before "Jetonun hazır" opens, and the
// free note sent once. lib/live is a stand-in, lib/api the real one, the server a fake.
import { register } from 'node:module';
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

register('./api-stub-hooks.mjs', import.meta.url);
register('./live-stub-hooks.mjs', import.meta.url, { data: ['react-native', '@/lib/live'] });
process.env.EXPO_PUBLIC_API_URL = 'http://api.test';

type Seen = { method: string; path: string; body: Record<string, unknown> | undefined };
let seen: Seen[] = [];
let route: (s: Seen) => unknown = () => ({});
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const u = new URL(String(input));
  const s: Seen = { method: init?.method ?? 'GET', path: u.pathname + u.search, body: init?.body ? JSON.parse(String(init.body)) : undefined };
  seen.push(s);
  const r = route(s) as { status?: number } | 'down';
  if (r === 'down') throw new TypeError('network down');
  return new Response(JSON.stringify(r), { status: typeof r.status === 'number' ? r.status : 200 });
}) as typeof fetch;

const k = await import('@/lib/live/one-on-one');
const r = await import('@/lib/live/call-ready');
const { myServerId } = await import('@/lib/live');

const T = Date.parse('2026-12-31T12:00:00.000Z');
const iso = (ms: number) => new Date(ms).toISOString();
let next = 100;
/** She called me, I pay, and it ended for my coins; at once unless told otherwise. */
const cutCall = (over: Record<string, unknown> = {}) =>
  ({
    id: ++next,
    kind: 'call',
    mode: 'voice',
    status: 'ended',
    endReason: 'coins',
    incoming: true,
    other: { id: 'b0b0b0b0-0000-4000-8000-000000000002', name: 'Ayşe', avatarUrl: null },
    iPay: true,
    iEarn: false,
    price: 60,
    free: false,
    maxSeconds: null,
    createdAt: iso(T - 5000),
    startedAt: iso(T),
    endedAt: iso(T),
    minutes: 0,
    coins: 0,
    serverNow: iso(T),
    ...over,
  }) as unknown as import('@/lib/live/one-on-one').CallView;
const store = () => (globalThis as unknown as { __asyncStore: Map<string, string> }).__asyncStore;

beforeEach(() => {
  const c = r.currentCut();
  if (c) r.dropCut(c.id);
  seen = [];
  route = () => ({});
});

test('bitiş ekranının sözleri: hiç başlamayan, yarıda kalan, yayıncının tarafı', () => {
  const cut = cutCall();
  assert.equal(k.endTitle(cut), 'Ayşe seni aradı');
  assert.equal(k.endText(cut), 'Konuşmak için jeton yükle.', 'sahiplerin cümlesi');
  const ran = cutCall({ endedAt: iso(T + 120_000), minutes: 2 });
  assert.equal(k.endTitle(ran), 'Ayşe');
  assert.equal(k.endText(ran), 'Jetonun bittiği için görüşme bitti');
  const hers = cutCall({ incoming: false, iPay: false, iEarn: true });
  assert.equal(k.endTitle(hers), 'Ayşe');
  assert.equal(k.endText(hers), 'Jetonu olmadığı için görüşme başlamadı');
  // A call I made myself never says "she called".
  assert.equal(k.endTitle(cutCall({ incoming: false })), 'Ayşe');
  assert.equal(k.endText(cutCall({ endReason: 'limit' })), 'Günlük harcama limitin dolduğu için görüşme bitti');
  // Hemen Tanış, after the free rights too: true for a match that ran.
  assert.equal(k.endText(cutCall({ kind: 'match', incoming: false, minutes: 1, endedAt: iso(T + 60_000) })), 'Jetonun bittiği için görüşme bitti');
});

test('yalnızca bana gelen, benim ödediğim ve jetondan biten arama saklanır', () => {
  for (const c of [cutCall({ incoming: false }), cutCall({ iPay: false }), cutCall({ endReason: 'hangup' }), cutCall({ kind: 'match' }), cutCall({ status: 'live', endReason: null })]) {
    r.noteCut(c);
    assert.equal(r.currentCut(), null);
  }
  const a = cutCall();
  const b = cutCall({ mode: 'video' });
  r.noteCut(b);
  r.noteCut(a);
  assert.equal(r.currentCut()?.id, b.id, 'en yenisi kalır');
  assert.equal(JSON.parse(store().get('similarclub:call-cut')!).mode, 'video');
  r.dropCut(b.id);
  assert.equal(store().has('similarclub:call-cut'), false);
  r.noteCut(b);
  assert.equal(r.currentCut(), null, 'kapatılan aynı arama için geri gelmez');
});

test('telefonda saklanan: başka hesap, bir günden eski ya da bozuk olan okunmaz', () => {
  const me = myServerId()!;
  const c = { me, id: 7, peer: 'p', name: 'Ayşe', avatarUrl: null, mode: 'voice', at: T };
  assert.deepEqual(r.readCut(c, me, T + 3600_000), c);
  assert.equal(r.readCut(c, 'baska', T), null);
  assert.equal(r.readCut(c, null, T), null);
  assert.equal(r.readCut(c, me, T + 24 * 3600_000 + 1), null);
  for (const bad of [null, 'x', { ...c, id: '7' }, { ...c, mode: 'dans' }, { ...c, name: undefined }]) assert.equal(r.readCut(bad, me, T), null);
});

test('ekran sunucu "hazır" deyince açılır; aynı bakiye iki kez sorulmaz, bağlantı yokken unutulmaz', async () => {
  r.noteCut(cutCall());
  const c = r.currentCut()!;
  route = () => ({ state: 'short' });
  assert.equal(await r.mayTell(c, 10), false);
  assert.equal(await r.mayTell(c, 10), false);
  assert.deepEqual(seen.map((s) => s.path), [`/api/calls/ready?call=${c.id}`], 'aynı jetonla tek soru');
  route = () => 'down';
  assert.equal(await r.mayTell(c, 500), false);
  route = () => ({ status: 404, error: 'yok' });
  assert.equal(await r.mayTell(c, 500), false, 'eski sunucu');
  assert.equal(r.currentCut()?.id, c.id);
  route = () => ({ state: 'ready' });
  assert.equal(await r.mayTell(c, 500), true);
  route = () => ({ state: 'over' });
  assert.equal(await r.mayTell(c, 600), false);
  assert.equal(r.currentCut(), null, 'olmayacak arama unutulur');
});

test('"Haber ver": gidince biter, geç kalınca sunucunun cümlesi, bağlantı yokken düğme kalır', async () => {
  const a = cutCall();
  r.noteCut(a);
  route = () => 'down';
  assert.equal((await r.tellReady(a.id)).kind, 'failed');
  assert.equal(r.currentCut()?.id, a.id);
  route = () => ({ sent: true, replay: false });
  assert.deepEqual(await r.tellReady(a.id), { kind: 'sent' });
  assert.deepEqual(seen.at(-1), { method: 'POST', path: '/api/calls/ready', body: { id: a.id } });
  assert.equal(r.currentCut(), null);
  const b = cutCall();
  r.noteCut(b);
  route = () => ({ status: 409, code: 'ready_over', error: 'Bu arama için artık haber verilemiyor.' });
  assert.deepEqual(await r.tellReady(b.id), { kind: 'over', text: 'Bu arama için artık haber verilemiyor.' });
  assert.equal(r.currentCut(), null);
  const c = cutCall();
  r.noteCut(c);
  route = () => ({ status: 409, code: 'insufficient', error: 'Yetersiz jeton' });
  assert.equal((await r.tellReady(c.id)).kind, 'failed');
  assert.equal(r.currentCut()?.id, c.id);
});

test('ekranlar: jetonu biten ödeyene "Tekrar ara" yok, ücret ve "ücret alınmadı" yazmaz', () => {
  const src = (f: string) => readFileSync(resolve(import.meta.dirname, '../src', f), 'utf8');
  assert.match(src('components/live-call.tsx'), /onAgain=\{call\.kind === 'call' && !broke \? again : undefined\}/);
  for (const f of ['app/jeton-hazir.tsx', 'components/live-call.tsx', 'lib/live/one-on-one.ts', 'components/match-lobby.tsx']) assert.doesNotMatch(src(f), /ücret alınmadı/i, f);
  assert.doesNotMatch(src('app/jeton-hazir.tsx'), /price|jeton\/dk/);
  // Her call back rings over an earlier call's end screen: the card hides only on the screen of this very call.
  assert.match(src('components/incoming-call.tsx'), /path\.startsWith\('\/arama'\) && opened === String\(call\.id\)/);
});
