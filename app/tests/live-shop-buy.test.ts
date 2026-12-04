/// <reference types="node" />
// lib/live's shop buy and old-app spend against a fake server (app-contract#1): a buy whose answer was lost (no
// answer, or the proxy's 502–504) may have gone through, so trying it again carries the same request id (the server
// answers "already done", never a second charge), and the phone says it is checking instead of "failed" and reads
// the wallet, Çantam and the Rütbe again. A definite refusal is still a refusal. lib/api is the real one; the
// storage, the screen-side modules and the catalog are stand-ins (tests/api-stub-hooks.mjs, tests/live-stub-hooks.mjs).
import { register } from 'node:module';
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';

register('./api-stub-hooks.mjs', import.meta.url);
register('./live-stub-hooks.mjs', import.meta.url, {
  data: ['expo-crypto', 'expo-router', 'react-native', '@/data/catalog', '@/data/mock', '@/lib/live/catalog-live', '@/lib/live/looks', '@/lib/mark-store', '@/lib/live/bag', '@/lib/live/rank'],
});
process.env.EXPO_PUBLIC_API_URL = 'http://api.test';

type Seen = { path: string; body: Record<string, unknown> | undefined };
type Reply = { status?: number; body?: unknown };
const g = globalThis as { __asyncStore?: Map<string, string>; __rereads?: string[] };
const store = (g.__asyncStore ??= new Map<string, string>());
store.set('similarclub:device-key', 'device-key-1');
let user = { id: '0b1c2d3e-0000-4000-8000-000000000001', name: 'Ali', coins: 50_000, diamonds: 0, createdAt: '2026-01-01' };

let seen: Seen[] = [];
let buyReplies: Reply[] = [];
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const path = new URL(String(input)).pathname;
  const body = init?.body ? JSON.parse(String(init.body)) : undefined;
  seen.push({ path, body });
  let r: Reply = { body: {} };
  if (path === '/api/auth/dev') r = { body: { session: 'S'.repeat(30), user } };
  else if (path === '/api/me') r = { body: { user } };
  else if (path === '/api/shop/buy' || path === '/api/wallet/spend') r = buyReplies.shift() ?? { body: { user, replay: false, economy: {} } };
  if (r.status === -1) throw new TypeError('network down');
  return new Response(JSON.stringify(r.body ?? {}), { status: r.status ?? 200 });
}) as typeof fetch;

const live = await import('@/lib/live');
await live.liveSignIn('Ali');

beforeEach(() => {
  seen = [];
  buyReplies = [];
  g.__rereads = [];
});

/** One liveShopBuy, until the server's answer reached `refused` or `done`. */
function buy(sku: string, price: number, days: number) {
  return new Promise<{ ok: true } | { ok: false; message: string; unsure: boolean | undefined }>((resolve) => {
    live.liveShopBuy(sku, price, days, (message: string, unsure?: boolean) => resolve({ ok: false, message, unsure }), () => resolve({ ok: true }));
  });
}
const refs = (path: string) => seen.filter((s) => s.path === path).map((s) => s.body?.ref);
const settle = () => new Promise((r) => setTimeout(r, 20));

test('cevabı kaybolan Rütbe alımı: tekrar deneme aynı istek numarasıyla gider, "alınamadı" denmez', async () => {
  buyReplies = [{ status: 504, body: {} }];
  const first = await buy('noble-3', 90_000, 90);
  assert.equal(first.ok, false);
  assert.equal(first.ok === false && first.unsure, true, 'sonucu belirsiz: doğrulanıyor');
  // The rereads run in the background: wait for them (a loaded test machine can take longer than one tick).
  for (let i = 0; i < 100 && (g.__rereads ?? []).length < 2; i++) await settle();
  assert.deepEqual([...(g.__rereads ?? [])].sort(), ['bag', 'rank'], 'Çantam ve Rütbe sunucudan yeniden okunur');
  assert.ok(seen.some((s) => s.path === '/api/me'), 'cüzdan yeniden okunur');

  const again = await buy('noble-3', 90_000, 90);
  assert.equal(again.ok, true);
  const [a, b] = refs('/api/shop/buy');
  assert.ok(a && a === b, 'aynı istek numarası: sunucu ikinci kez ücret almaz');
});

test('bağlantı hiç kurulamadı (0): aynı numara; sunucu kesin reddederse yeni numara ve "alınamadı"', async () => {
  buyReplies = [{ status: -1 }, { status: 409, body: { error: 'Yetersiz jeton', code: 'insufficient' } }];
  const first = await buy('fr-gold', 3000, 0);
  assert.equal(first.ok === false && first.unsure, true);
  const second = await buy('fr-gold', 3000, 0);
  assert.equal(second.ok === false && second.unsure, false, 'kesin ret');
  assert.equal(second.ok === false && second.message, 'Yetersiz jeton');
  await buy('fr-gold', 3000, 0);
  const [a, b, c] = refs('/api/shop/buy');
  assert.equal(a, b, 'belirsizden sonraki deneme aynı numara');
  assert.notEqual(b, c, 'kesin cevaptan sonra yeni alım yeni numara');
});

test('eski uygulama yolu (api.spend): cevabı kaybolan harcama tekrar denenirse aynı numara', async () => {
  buyReplies = [{ status: 502, body: {} }];
  live.liveSpend(25_000, 'Rütbe: Dük (30 gün)');
  await settle();
  live.liveSpend(25_000, 'Rütbe: Dük (30 gün)');
  await settle();
  const [a, b] = refs('/api/wallet/spend');
  assert.ok(a && a === b);
});
