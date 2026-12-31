/// <reference types="node" />
// Hemen Tanış's card on this phone (lib/live/match-ring, lib/live/one-on-one) against a fake server: which card shows,
// a declined one stays away, joining opens the match held (the card's screen shows it, as an answered call), a late
// press closes the card with the server's sentence, no connection keeps it for another press, and a wait nobody
// joined says so. lib/live is a stand-in, lib/api the real one.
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
const { heldCall, releaseCall } = await import('@/lib/live/call-session');
const { firstRing, readRings, takeMatchAsk, askMatch } = await import('@/lib/live/match-ring');

const NOW = '2026-12-27T12:00:00.000Z';
const match = (id: number, status = 'live') => ({
  id,
  kind: 'match',
  mode: 'voice',
  status,
  endReason: null,
  incoming: false,
  other: { id: 'b0b0b0b0-0000-4000-8000-000000000002', name: 'Can', avatarUrl: null },
  iPay: false,
  iEarn: true,
  price: 60,
  free: false,
  maxSeconds: null,
  createdAt: NOW,
  startedAt: NOW,
  endedAt: status === 'live' ? null : NOW,
  minutes: 0,
  coins: 0,
  serverNow: NOW,
});
const ring = (id: number, seconds = 30, mode = 'voice') => ({ id, mode, seconds });
const show = async (...rings: unknown[]) => {
  route = () => ({ call: null, rings });
  await k.refreshCall();
};

beforeEach(async () => {
  await show();
  const h = heldCall();
  if (h) releaseCall(h.id);
  seen = [];
});

test('sunucunun kartları: bozuk ya da süresi bitmiş olan okunmaz, bilinmeyen tür gösterilmez', () => {
  assert.deepEqual(readRings(undefined, 1000), [], 'eski sunucu');
  assert.deepEqual(readRings([ring(1), ring(2, 0), { id: 'x', mode: 'voice', seconds: 9 }, ring(3, 9, 'dans'), null, { ...ring(4, 500, 'video'), earn: 100 }], 1000), [
    { id: 1, mode: 'voice', earn: 0, endsAt: 31_000 },
    { id: 4, mode: 'video', earn: 100, endsAt: 41_000 },
  ]);
});
test('tek kart: en çok bekleyen; reddedilen ve süresi biten atlanır', () => {
  const rings = readRings([ring(1, 5), ring(2, 20)], 0);
  assert.equal(firstRing(rings, new Set(), 0)?.id, 1);
  assert.equal(firstRing(rings, new Set([1]), 0)?.id, 2);
  assert.equal(firstRing(rings, new Set(), 5_000)?.id, 2);
  assert.equal(firstRing(rings, new Set(), 20_000), null);
});

test('kart okunur, reddedilince gider ve aynı çağrı bir daha çıkmaz', async () => {
  await show(ring(11), ring(12));
  assert.equal(seen[0].path, '/api/calls/current?rings=1&meet=1');
  assert.equal(k.currentRing()?.id, 11);
  k.dropRing(11);
  assert.equal(k.currentRing()?.id, 12, 'sıradaki');
  await show(ring(11));
  assert.equal(k.currentRing(), null);
});

test('katıl: görüşme açılır ve arama ekranı için tutulur, kart gider', async () => {
  await show(ring(21));
  route = () => ({ call: match(900), rights: {} });
  const c = await k.acceptRing(21, true);
  assert.deepEqual([seen.at(-1)?.path, seen.at(-1)?.body], ['/api/match/accept', { ring: 21 }]);
  assert.deepEqual([c.id, k.currentCall()?.id, heldCall()?.id], [900, 900, 900]);
  assert.equal(k.currentRing(), null);
  assert.equal(k.pressedRing(), false);
});
test('erkeğin kartı: ücretsiz mi ücretli mi olduğu okunur; anlaşılmayan ücretli sayılır, ücretsiz demez', () => {
  const costs = [{ free: true, seconds: 58 }, { free: false, seconds: 0 }, { free: true }, null, 'x'].map((cost, i) => ({ ...ring(i + 1), cost }));
  const paid = { free: false, seconds: 0 };
  assert.deepEqual(readRings(costs, 0).map((r) => r.cost), [{ free: true, seconds: 58 }, paid, paid, paid, paid]);
  assert.equal('cost' in readRings([ring(1)], 0)[0], false, 'yayıncının kartı');
});
test('erkeğin kartına basınca gördüğü (ücretsiz ya da ücretli) sunucuya gider; değiştiyse görüşme açılmaz', async () => {
  await show({ ...ring(25), cost: { free: true, seconds: 58 } });
  assert.deepEqual(k.currentRing()?.cost, { free: true, seconds: 58 });
  route = () => ({ status: 409, error: 'Ücretsiz hakkın bitti', code: 'price_changed' });
  await assert.rejects(k.acceptRing(25, true, true), /hakkın bitti/);
  assert.deepEqual(seen.at(-1)?.body, { ring: 25, free: true });
  assert.equal(k.currentRing(), null);
});
test('odadayken erkeğin kartı istenmez: çıkmayan kart günlük sayıdan düşmez', () => {
  const src = readFileSync(resolve(import.meta.dirname, '../src/lib/live/one-on-one.ts'), 'utf8');
  assert.match(src, /getSession\(\)\.session \? '' : '&meet=1'/);
  assert.equal(src.match(/'GET', current1v1\(\)/g)?.length, 2, 'iki okuma da aynı adresi kullanır');
});
test('Hemen Tanış ekranındayken katılınca o ekran gösterir: arama ekranı için tutulmaz', async () => {
  await show(ring(22));
  route = () => ({ call: match(901), rights: {} });
  await k.acceptRing(22, false);
  assert.equal(heldCall(), null);
});
test('geç basan: kart kapanır, sunucunun cümlesi gelir', async () => {
  await show(ring(31));
  route = () => ({ status: 409, error: 'Başka biri senden önce katıldı.', code: 'ring_taken' });
  await assert.rejects(k.acceptRing(31, true), /senden önce/);
  assert.equal(k.currentRing(), null);
  assert.equal(heldCall(), null);
});
test('bağlantı yoksa kart durur: yeniden basılır, cevabı kaybolan görüşme bulununca açılabilir', async () => {
  await show(ring(41));
  route = () => 'down';
  await assert.rejects(k.acceptRing(41, true));
  assert.equal(k.currentRing()?.id, 41);
  assert.equal(k.pressedRing(), true);
});

test('eşleşme durumu yeni uygulama olduğunu söyler; kimse katılmadıysa cevap bunu taşır', async () => {
  route = () => ({ state: 'idle', mode: null, call: null, nobody: true, rights: {} });
  const r = await k.matchState();
  assert.deepEqual(seen.at(-1)?.body, { ring: true });
  assert.equal(r.nobody, true);
});

test('"Başka biriyle tanış" isteği bir kez kullanılır', () => {
  assert.equal(takeMatchAsk(), null);
  askMatch('video');
  assert.equal(takeMatchAsk(), 'video');
  assert.equal(takeMatchAsk(), null);
});

test('kime "Başka biriyle tanış" çıkar: aradığı kişi açmadı, reddetti ya da meşgul; kendi vazgeçtiğinde çıkmaz', () => {
  const call = (status: string, incoming = false, kind = 'call') => ({ ...match(1, status), kind, incoming }) as never;
  const can = { can: true } as never;
  assert.equal(k.offersMatch(call('missed'), can), true);
  assert.equal(k.offersMatch(call('declined'), can), true);
  assert.equal(k.offersMatch(call('cancelled'), can), false);
  assert.equal(k.offersMatch(call('ended'), can), false);
  assert.equal(k.offersMatch(call('missed', true), can), false, 'aranan kişi');
  assert.equal(k.offersMatch(call('missed'), { can: false } as never), false);
  assert.equal(k.offersMatch(call('missed'), {} as never), false, 'eski sunucu');
  assert.equal(k.offersMatch(call('missed'), null), false);
});

test('Hemen Tanış isteği ekran açılınca okunur, ilk çizimde değil: yarıda bırakılan çizim onu yutmaz', () => {
  const src = readFileSync(resolve(import.meta.dirname, '../src/components/live-match.tsx'), 'utf8');
  assert.match(src, /useEffect\(\(\) => setAsk\(takeMatchAsk\(\)\), \[\]\)/);
  assert.doesNotMatch(src, /useState\(takeMatchAsk/);
});
