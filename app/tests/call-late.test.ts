/// <reference types="node" />
// Answers that come late in 1v1 (lib/live/one-on-one) against a fake server: "İptal" pressed while a call was being
// placed cancels it the moment it exists instead of letting it ring on, small; a Hemen Tanış answer that comes after
// the screen is gone ends the match it brought and leaves the queue it joined (a match the leave itself brings is hung
// up), so no match goes on unseen and paid for; and a media token that comes after the call's end finds it no longer
// live (stillLive), so its room isn't joined. How the screens use them is checked in their source. lib/live is a
// stand-in, lib/api the real one (tests/api-stub-hooks.mjs, tests/live-stub-hooks.mjs).
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';

register('./api-stub-hooks.mjs', import.meta.url);
register('./live-stub-hooks.mjs', import.meta.url, { data: ['react-native', '@/lib/live'] });
process.env.EXPO_PUBLIC_API_URL = 'http://api.test';

type Seen = { method: string; path: string; body: Record<string, unknown> | undefined };
/** A reply's body, or 'down' for no connection. */
type Reply = unknown;
let seen: Seen[] = [];
let route: (s: Seen) => Reply = () => ({});
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const s: Seen = { method: init?.method ?? 'GET', path: new URL(String(input)).pathname, body: init?.body ? JSON.parse(String(init.body)) : undefined };
  seen.push(s);
  const r = await route(s);
  if (r === 'down') throw new TypeError('network down');
  return new Response(JSON.stringify(r ?? {}), { status: 200 });
}) as typeof fetch;

const k = await import('@/lib/live/one-on-one');

const NOW = '2026-12-05T12:00:00.000Z';
const view = (id: number, status: string, kind: 'call' | 'match' = 'call') => ({
  id,
  kind,
  mode: 'voice',
  status,
  endReason: status === 'live' || status === 'ringing' ? null : 'hangup',
  incoming: false,
  other: { id: 'b0b0b0b0-0000-4000-8000-000000000002', name: 'Ada', avatarUrl: null },
  iPay: true,
  iEarn: false,
  price: 600,
  free: false,
  maxSeconds: null,
  createdAt: NOW,
  startedAt: status === 'ringing' ? null : NOW,
  endedAt: status === 'live' || status === 'ringing' ? null : NOW,
  minutes: 0,
  coins: 0,
  serverNow: NOW,
});
const RIGHTS = { streamer: false, free: 3, freeLeft: 0, nextFreeAt: null, seconds: 58, price: { voice: 600, video: 750 } };
const paths = () => seen.map((s) => `${s.method} ${s.path}`);
const ends = () => seen.filter((s) => s.path === '/api/calls/end').map((s) => s.body);

beforeEach(async () => {
  // Nothing open: the store starts empty.
  route = () => ({ call: null });
  await k.refreshCall();
  seen = [];
});

test('arama kurulurken basılan İptal: arama oluşur oluşmaz iptal edilir, küçük pencerede çalmaz', async () => {
  let cancelled = false;
  route = (s) => {
    // The person taps İptal while the request is on its way.
    if (s.path === '/api/calls') return (cancelled = true), { call: view(41, 'ringing') };
    if (s.path === '/api/calls/end') return { call: view(41, 'cancelled') };
    return {};
  };
  const c = await k.startCall('b0b0b0b0-0000-4000-8000-000000000002', 'voice', undefined, () => cancelled);
  assert.equal(c, null, 'ekran aramayı tutmaz (küçük pencere yok)');
  assert.deepEqual(ends(), [{ id: 41 }], 'sunucuda iptal edilir: karşı tarafın telefonu çalmayı bırakır');
  assert.equal(k.currentCall(), null, 'açık arama kalmaz, saklı arama da kalmaz');
});

test('İptal sunucuya ulaşamazsa arama eskisi gibi küçük pencerede çalar (kapatılabilir)', async () => {
  route = (s) => (s.path === '/api/calls' ? { call: view(42, 'ringing') } : s.path === '/api/calls/end' ? 'down' : {});
  const c = await k.startCall('b0b0b0b0-0000-4000-8000-000000000002', 'voice', undefined, () => true);
  assert.equal(c?.id, 42);
  assert.equal(k.currentCall()?.status, 'ringing');
});

test('İptal basılmadıysa arama çalar (değişmedi)', async () => {
  route = (s) => (s.path === '/api/calls' ? { call: view(43, 'ringing') } : {});
  const c = await k.startCall('b0b0b0b0-0000-4000-8000-000000000002', 'voice', undefined, () => false);
  assert.equal(c?.id, 43);
  assert.equal(k.currentCall()?.id, 43);
  assert.deepEqual(ends(), []);
});

test('ses anahtarı aramanın bitişinden sonra gelirse: arama artık canlı değil, odasına girilmez', async () => {
  route = () => ({ call: view(50, 'live') });
  await k.refreshCall();
  assert.equal(k.stillLive(50), true, 'canlı arama');
  assert.equal(k.stillLive(51), false, 'başka arama');
  route = () => ({ call: view(50, 'ended') });
  await k.hangUp(50);
  assert.equal(k.stillLive(50), false, 'biten arama');
  k.dismissCall(50);
  assert.equal(k.stillLive(50), false, 'kapatılan arama');
  route = () => ({ call: view(52, 'ringing') });
  await k.refreshCall();
  assert.equal(k.stillLive(52), false, 'çalan arama henüz canlı değil');
});

test('kapatma sunucuya ulaşmazsa: arama bu telefonda biter, sunucuya her bakışta yeniden söylenir', async () => {
  const stop = k.watchCalls();
  try {
    route = () => ({ call: view(55, 'live') });
    await k.refreshCall();
    route = () => 'down';
    assert.equal(await k.endCall(55), false, 'cevap gelmedi');
    assert.equal(k.stillLive(55), false, 'bu telefonda bitti: sesi bırakılır, odasına yeniden girilmez');
    // The next look at the call asks for the end again, never a beat (a beat would keep the minutes running).
    seen = [];
    route = (s) => (s.path === '/api/calls/end' ? { call: view(55, 'ended') } : { call: view(55, 'live') });
    k.beatNow();
    for (let i = 0; i < 50 && k.currentCall()?.status !== 'ended'; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal(k.currentCall()?.status, 'ended');
    assert.deepEqual(paths().filter((p) => p.includes('/calls/')), ['POST /api/calls/end']);
  } finally {
    stop();
  }
});

test('sunucu kapatmayı reddederse arama olduğu gibi kalır', async () => {
  route = () => ({ call: view(56, 'live') });
  await k.refreshCall();
  assert.equal(await k.endCall(56), true);
  route = () => ({ call: view(57, 'live') });
  await k.refreshCall();
  assert.equal(k.stillLive(57), true, 'biten arama yenisini etkilemez');
});

test('Hemen Tanış ekranı kapanınca kuyruktan çıkılır; çıkışın getirdiği eşleşme kapatılır', async () => {
  // A server that answers the leave with the match it made a moment before (one before it ended those itself).
  route = (s) =>
    s.path === '/api/match/leave' ? { state: 'matched', call: view(60, 'live', 'match'), rights: RIGHTS } : s.path === '/api/calls/end' ? { call: view(60, 'ended', 'match') } : {};
  await k.quitMatch();
  assert.deepEqual(paths(), ['POST /api/match/leave', 'POST /api/calls/end']);
  assert.deepEqual(ends(), [{ id: 60 }]);
  assert.equal(k.currentCall(), null, 'telefonda görünmeyen, vurulan eşleşme kalmaz');
  // Today's server ends it itself and answers "idle": nothing more to do.
  seen = [];
  route = (s) => (s.path === '/api/match/leave' ? { state: 'idle', call: null, rights: RIGHTS } : {});
  await k.quitMatch();
  assert.deepEqual(paths(), ['POST /api/match/leave']);
});

test('ekran gittikten sonra gelen eşleşme cevabı: eşleşme kapanır, bekleme bırakılır', async () => {
  route = (s) => (s.path === '/api/calls/end' ? { call: view(70, 'ended', 'match') } : s.path === '/api/match/leave' ? { state: 'idle', call: null, rights: RIGHTS } : {});
  await k.dropMatchAnswer({ state: 'matched', call: view(70, 'live', 'match') as never, rights: RIGHTS });
  assert.deepEqual(paths(), ['POST /api/calls/end'], 'eşleşmeyle gelen cevap: eşleşme kapanır');
  assert.equal(k.currentCall(), null);
  seen = [];
  await k.dropMatchAnswer({ state: 'waiting', mode: 'voice', call: null, rights: RIGHTS });
  assert.deepEqual(paths(), ['POST /api/match/leave'], 'kuyruğa giren cevap: kuyruktan çıkılır');
  seen = [];
  await k.dropMatchAnswer({ state: 'idle', call: null, rights: RIGHTS });
  await k.dropMatchAnswer({ state: 'matched', call: view(71, 'ended', 'match') as never, rights: RIGHTS });
  assert.deepEqual(paths(), [], 'bitmiş eşleşme ya da boş cevap: bir şey yapılmaz');
});

test('ekranlar bunları kullanır: geç cevaplar ve geç gelen ses anahtarı', () => {
  const src = (f: string) => readFileSync(resolve(import.meta.dirname, '../src', f), 'utf8');
  const match = src('components/live-match.tsx');
  assert.match(match, /quitMatch\(\)/, 'Hemen Tanış kapanırken kuyruktan çıkış, gelen eşleşmeyi de kapatır');
  assert.match(match, /if \(!alive\.current\) return void dropMatchAnswer\(r\)/, 'ekran gidince gelen cevap tutulmaz');
  // Every match answer goes through it: the join's, the leave's (Vazgeç), the poll's and the first read's.
  assert.match(match, /answer\(await joinMatch\(m\)\)/);
  assert.match(match, /leaveMatch\(\)\s*\.then\(answer\)/);
  assert.equal(match.match(/matchState\(\)\s*\.then\(answer\)/g)?.length, 2);
  assert.match(match, /alive\.current && stillLive\(id\) \? joinCallMedia/, 'geç gelen ses anahtarıyla eşleşmenin odasına girilmez');
  assert.match(match, /joined\.current !== null && callMediaId\(\) === joined\.current\) leaveCallMedia\(\)/, 'ekran yalnız kendi eşleşmesinin sesinden çıkar');
  const mini = src('components/call-mini.tsx');
  assert.match(mini, /heldCall\(\)\?\.id === id && stillLive\(id\) \? joinCallMedia/, 'biten aramanın geç gelen anahtarıyla odaya girilmez');
  const screen = src('components/live-call.tsx');
  assert.match(screen, /startCall\(to, callMode, shown, \(\) => cancelled\.current\)/, 'arama kurulurken İptal aramayı iptal eder');
  assert.match(screen, /if \(!mine\) cancelled\.current = true;/);
});

test('küçük pencere yalnız kendi girdiği aramanın odasından çıkar; arama gösterilmez olunca da çıkar', () => {
  const mini = readFileSync(resolve(import.meta.dirname, '../src/components/call-mini.tsx'), 'utf8');
  // Every leave but sign-out's goes through one place, which leaves only the room of the call this host joined.
  assert.match(mini, /if \(was !== null && callMediaId\(\) === was\) leaveCallMedia\(\);/, 'başka ekranın (Hemen Tanış) odasına dokunmaz');
  assert.equal(mini.match(/leaveCallMedia\(\);/g)?.length, 2, 'çıkışlar tek yerden (bir de oturum kapanırken)');
  // The call no longer held and shown (a read found no open call, its end unseen): its room is left too, not kept.
  assert.match(mini, /if \(id === null \|\| !k \|\| k\.id !== id\) \{\s*(\/\/[^\n]*\s*)*leaveJoined\(joined\);\s*return;/, 'gösterilmeyen aramanın odasında kalınmaz');
  assert.match(mini, /status !== 'live' && status !== 'ringing' && joined\.current === id\) leaveJoined\(joined\)/, 'biten arama');
  assert.match(mini, /if \(joined\.current === held\.id\) leaveJoined\(joined\)/, 'yerine başka arama gelen arama');
});
