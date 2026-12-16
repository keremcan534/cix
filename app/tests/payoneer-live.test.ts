/// <reference types="node" />
// Payoneer in live mode (lib/live/payoneer, lib/live/withdraw): Para çek's list answer (GET /api/wallet/withdrawals)
// carries the Payoneer state, or none from an older server; GET /api/payoneer answers 404 on an older server (hidden);
// linking opens only Payoneer's https page and asks the server again when the person comes back to the app; a
// Payoneer request sends no holder or account; another account starts from nothing. The hooks run without a screen
// (tests/live-stub-hooks.mjs: React, react-native's AppState and Linking, expo-router and lib/live are stand-ins);
// lib/api is the real one against a fake server (tests/api-stub-hooks.mjs).
import { register } from 'node:module';
import { beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';

register('./api-stub-hooks.mjs', import.meta.url);
register('./live-stub-hooks.mjs', import.meta.url, { data: ['react', 'react-native', 'expo-router', '@/lib/live', '@/lib/live/while-active'] });
process.env.EXPO_PUBLIC_API_URL = 'http://api.test';

type Seen = { method: string; path: string; body: Record<string, unknown> | undefined };
type Reply = { status?: number; body?: unknown };
type Drawn<T> = { readonly value: T; readonly draws: number; draw: () => void; unmount: () => void };

let seen: Seen[] = [];
let route: (s: Seen) => Reply = () => ({ body: {} });
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const s: Seen = { method: init?.method ?? 'GET', path: new URL(String(input)).pathname, body: init?.body ? JSON.parse(String(init.body)) : undefined };
  seen.push(s);
  const r = route(s);
  return new Response(JSON.stringify(r.body ?? {}), { status: r.status ?? 200 });
}) as typeof fetch;

const payoneer = await import('@/lib/live/payoneer');
const withdraw = await import('@/lib/live/withdraw');
const { mount } = (globalThis as unknown as { __hooks: { mount: <T>(hook: () => T) => Drawn<T> } }).__hooks;
const live = (globalThis as unknown as { __live: { switchTo: (id: string | null) => void } }).__live;
const app = (globalThis as unknown as { __appState: { change: (s: string) => void } }).__appState;
const { AppState } = (await import('react-native')) as unknown as { AppState: { currentState: string } };
const g = globalThis as unknown as { __focused?: boolean; __opened?: string[] };
const settle = () => new Promise((done) => setTimeout(done, 10));

const PENDING = { status: 'pending', linkedAt: '2026-12-16T10:00:00.000Z', checkedAt: null };
const ACTIVE = { status: 'active', linkedAt: '2026-12-16T10:00:00.000Z', checkedAt: '2026-12-16T10:30:00.000Z' };
const RULES = { minDiamonds: 10000, maxDiamonds: 1000000, weeklyDiamonds: 10000000, weekUsed: 0 };
const LIST = { withdrawals: [], withdrawable: 60000, locked: 0, rules: RULES };
const WITHDRAWAL = { id: 7, diamonds: 60000, usd: 60, method: 'payoneer', holder: 'A', account: 'Payoneer · 1', status: 'pending', statusLabel: 'Beklemede', note: '', createdAt: '2026-12-16T11:00:00.000Z', decidedAt: null };

/** What a screen shows now, without reading (the hooks' effects don't run behind another screen). */
function shown() {
  g.__focused = false;
  const p = mount(() => payoneer.usePayoneer());
  const w = mount(() => withdraw.useServerWithdrawals());
  const out = { payoneer: p.value, withdraw: w.value };
  p.unmount();
  w.unmount();
  g.__focused = true;
  return out;
}
const calls = (path: string) => seen.filter((s) => s.path === path);

beforeEach(() => {
  seen = [];
  route = () => ({ body: {} });
  g.__opened = [];
  g.__focused = true;
  AppState.currentState = 'active';
  // A new account each time: nothing of the last test's state is left.
  live.switchTo(null);
  live.switchTo('A');
});

describe('Para çek listesindeki Payoneer alanı', () => {
  test('eski sunucu alan göndermez: null; Payoneer gizli kalır', async () => {
    route = (s) => (s.path === '/api/wallet/withdrawals' ? { body: LIST } : { body: {} });
    await withdraw.loadWithdrawals();
    const now = shown();
    assert.equal(now.withdraw.loaded, true);
    assert.equal(now.withdraw.payoneer, null);
    assert.equal(now.payoneer.on, false);
  });

  test('alan varsa okunur ve Para çek’in Payoneer seçeneği onu gösterir', async () => {
    route = (s) => (s.path === '/api/wallet/withdrawals' ? { body: { ...LIST, payoneer: { on: true, sandbox: true, payee: ACTIVE } } } : { body: {} });
    await withdraw.loadWithdrawals();
    const now = shown();
    assert.deepEqual(now.withdraw.payoneer, { on: true, sandbox: true, payee: ACTIVE });
    assert.deepEqual([now.payoneer.on, now.payoneer.sandbox, now.payoneer.payee?.status, now.payoneer.loaded], [true, true, 'active', true]);
  });

  test('bağlamadan önce başlayıp sonra gelen liste bağlantıyı geri almaz', async () => {
    let answer: () => void = () => {};
    const gate = new Promise<void>((r) => (answer = r));
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const path = new URL(String(input)).pathname;
      if (path === '/api/wallet/withdrawals') {
        await gate;
        return new Response(JSON.stringify({ ...LIST, payoneer: { on: true, sandbox: false, payee: null } }), { status: 200 });
      }
      return realFetch(input, init);
    }) as typeof fetch;
    route = () => ({ body: { url: 'https://payouts.example/register?t=B', payee: PENDING } });
    const reading = withdraw.loadWithdrawals();
    await settle();
    await payoneer.linkPayoneer(false);
    answer();
    await reading;
    globalThis.fetch = realFetch;
    const now = shown();
    assert.equal(now.payoneer.payee?.status, 'pending', 'bağlantı görünür kalır');
    assert.deepEqual(now.withdraw.payoneer, { on: true, sandbox: false, payee: null }, 'listenin kendi alanı olduğu gibi');
  });

  test('bozuk alan Payoneer’i kapalı sayar, listeyi bozmaz', async () => {
    route = (s) => (s.path === '/api/wallet/withdrawals' ? { body: { ...LIST, payoneer: 'açık' } } : { body: {} });
    await withdraw.loadWithdrawals();
    const now = shown();
    assert.deepEqual(now.withdraw.payoneer, { on: false, sandbox: false, payee: null });
    assert.equal(now.withdraw.withdrawable, 60000);
    assert.equal(now.payoneer.on, false);
  });
});

describe('Payoneer durumu', () => {
  test('eski sunucu (404): gizli; ağ hatası son durumu bozmaz', async () => {
    route = () => ({ status: 404, body: { error: 'Bulunamadı' } });
    assert.deepEqual(await payoneer.loadPayoneer(), { on: false, sandbox: false, payee: null });
    assert.deepEqual([shown().payoneer.on, shown().payoneer.loaded], [false, true]);

    route = () => ({ body: { on: true, sandbox: false, payee: PENDING } });
    await payoneer.loadPayoneer();
    route = () => ({ status: 503, body: { error: 'Sunucu meşgul' } });
    await assert.rejects(payoneer.loadPayoneer());
    assert.equal(shown().payoneer.payee?.status, 'pending', 'hata son durumu silmez');
  });

  test('ekrana gelince okur; başka hesaba geçince sıfırdan başlar', async () => {
    route = () => ({ body: { on: true, sandbox: false, payee: ACTIVE } });
    const screen = mount(() => payoneer.usePayoneer());
    await settle();
    assert.equal(calls('/api/payoneer').length, 1);
    screen.draw();
    assert.equal(screen.value.payee?.status, 'active');
    screen.unmount();

    live.switchTo('B');
    assert.deepEqual([shown().payoneer.on, shown().payoneer.payee, shown().payoneer.loaded], [false, null, false], 'A’nın bağlantısı görünmez');
  });

  test('A için başlayan okuma B girdikten sonra gelirse alınmaz', async () => {
    let answer: (r: Response) => void = () => {};
    const realFetch = globalThis.fetch;
    globalThis.fetch = (() => new Promise<Response>((r) => (answer = r))) as typeof fetch;
    const reading = payoneer.loadPayoneer();
    await settle();
    live.switchTo('B');
    answer(new Response(JSON.stringify({ on: true, sandbox: false, payee: ACTIVE }), { status: 200 }));
    await reading;
    globalThis.fetch = realFetch;
    assert.equal(shown().payoneer.on, false);
  });
});

describe('Payoneer bağlama', () => {
  test('sunucunun verdiği https sayfası açılır; dönünce Payoneer’e sorulur', async () => {
    route = (s) =>
      s.path === '/api/payoneer/link'
        ? { body: { url: 'https://payouts.example/register?t=A', payee: PENDING } }
        : s.path === '/api/payoneer/refresh'
          ? { body: { on: true, sandbox: false, payee: ACTIVE } }
          : { body: { on: true, sandbox: false, payee: null } };
    const screen = mount(() => payoneer.usePayoneer());
    await settle();
    await payoneer.linkPayoneer(true);
    assert.deepEqual(calls('/api/payoneer/link').map((s) => s.body), [{ existing: true }]);
    assert.deepEqual(g.__opened, ['https://payouts.example/register?t=A']);
    screen.draw();
    assert.equal(screen.value.payee?.status, 'pending');

    // To the browser and back: the server is asked to ask Payoneer.
    AppState.currentState = 'background';
    app.change('background');
    AppState.currentState = 'active';
    app.change('active');
    await settle();
    assert.equal(calls('/api/payoneer/refresh').length, 1);
    screen.draw();
    assert.equal(screen.value.payee?.status, 'active');

    // Back again with an approved link and no page opened: only read.
    app.change('background');
    app.change('active');
    await settle();
    assert.equal(calls('/api/payoneer/refresh').length, 1);
    assert.equal(calls('/api/payoneer').length, 2);
    screen.unmount();
  });

  test('https olmayan adres açılmaz; sunucunun Türkçe hatası iletilir', async () => {
    route = () => ({ body: { url: 'javascript:alert(1)', payee: null } });
    await assert.rejects(payoneer.linkPayoneer(false), /Payoneer sayfası alınamadı/);
    assert.deepEqual(g.__opened, []);
    route = () => ({ status: 502, body: { code: 'payoneer_error', error: 'Payoneer şu an cevap vermiyor. Biraz sonra tekrar dene.' } });
    await assert.rejects(payoneer.linkPayoneer(false), /Payoneer şu an cevap vermiyor/);
    assert.deepEqual(g.__opened, []);
  });
});

describe('Payoneer ile çekim talebi', () => {
  test('ad ve hesap gönderilmez; yöntem payoneer', async () => {
    route = (s) => (s.path === '/api/wallet/withdraw' ? { body: { user: {}, replay: false, withdrawal: WITHDRAWAL } } : { body: LIST });
    await withdraw.liveWithdraw({ diamonds: 60000, method: 'payoneer', holder: 'yazılmaz', account: 'yazılmaz' });
    const sent = calls('/api/wallet/withdraw').map((s) => ({ ...s.body, ref: undefined }));
    assert.deepEqual(sent, [{ diamonds: 60000, method: 'payoneer', details: {}, ref: undefined }]);
  });

  test('bağlantı kullanılamıyorsa (409) Payoneer durumu yeniden okunur', async () => {
    route = (s) =>
      s.path === '/api/wallet/withdraw'
        ? { status: 409, body: { code: 'payoneer_not_ready', error: 'Payoneer hesabın henüz onaylanmadı.' } }
        : { body: { on: true, sandbox: false, payee: { ...ACTIVE, status: 'inactive' } } };
    await assert.rejects(withdraw.liveWithdraw({ diamonds: 60000, method: 'payoneer', holder: '', account: '' }), /henüz onaylanmadı/);
    await settle();
    assert.equal(calls('/api/payoneer').length, 1);
    assert.equal(shown().payoneer.payee?.status, 'inactive');
  });

  test('IBAN talebi eskisi gibi ad ve hesapla gider', async () => {
    route = (s) => (s.path === '/api/wallet/withdraw' ? { body: { user: {}, replay: false, withdrawal: { ...WITHDRAWAL, method: 'iban' } } } : { body: LIST });
    await withdraw.liveWithdraw({ diamonds: 60000, method: 'iban', holder: ' A B ', account: 'GB82 WEST 1234 5698 7654 32' });
    assert.deepEqual(calls('/api/wallet/withdraw')[0].body?.details, { holder: 'A B', account: 'GB82 WEST 1234 5698 7654 32' });
  });
});
