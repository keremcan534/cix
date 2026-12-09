/// <reference types="node" />
// "Odanı aç" below the Cömertlik level the server asks (lib/live/room-open, components/room/room-wealth-notice): the
// level, mine and the points come from the server (open-check before the form, the 403 room_wealth refusal after),
// never from the app; anything else is not this window. lib/api runs against a fake server (tests/api-stub-hooks.mjs).
import { register } from 'node:module';
import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { roomWealthRefusal, wealthNeedOf, wealthNeedText, wealthProgress } from '@/lib/live/room-open';

register('./api-stub-hooks.mjs', import.meta.url);
process.env.EXPO_PUBLIC_API_URL = 'http://api.test';

const store = ((globalThis as { __asyncStore?: Map<string, string> }).__asyncStore ??= new Map<string, string>());
const USER = { id: 'u-1', name: 'Ali', coins: 0, diamonds: 0, createdAt: '2026-01-01' };
let route: (method: string, path: string) => { status?: number; body?: unknown } = () => ({ body: {} });
let fresh = 0;
const startApp = async (): Promise<typeof import('../src/lib/api.ts')> => import(`../src/lib/api.ts?room-open=${++fresh}`);

const realFetch = globalThis.fetch;
beforeEach(() => {
  store.clear();
  store.set('similarclub:device-key', 'device-key-1');
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const r = route(init?.method ?? 'GET', new URL(String(input)).pathname);
    return new Response(JSON.stringify(r.body ?? {}), { status: r.status ?? 200 });
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

const REFUSAL = { error: 'Oda açmak için Cömertlik seviyen en az 12 olmalı (şu an 4).', code: 'room_wealth', need: 12, have: 4, points: 3000, needPoints: 12000 };

describe('Oda açma: Cömertlik penceresi', () => {
  test('sunucunun reddi pencereye döner; eşik sunucudan gelir (12), uygulama yazmaz', async () => {
    const api = await startApp();
    route = (m, p) => (m === 'POST' && p === '/api/rooms' ? { status: 403, body: REFUSAL } : { body: { user: USER, session: 's-1', isNew: false } });
    const e = await api.createRoom('Gece').then(
      () => null,
      (x: unknown) => x,
    );
    const n = roomWealthRefusal(e);
    assert.deepEqual(n, { need: 12, have: 4, points: 3000, needPoints: 12000 });
    const t = wealthNeedText(n!);
    assert.equal(t.title, 'Oda açmak için Cömertlik Lv.12');
    assert.match(t.body, /12\. seviyeye ulaştığında kendi odanı açabilirsin/);
    assert.equal(t.now, 'Şu an Lv.4');
    assert.equal(t.points, '3.000 / 12.000 puan');
    assert.equal(wealthProgress(n!), 0.25);
  });

  test('ön kontrol: ok false pencere, ok true (izinli, yönetici, eski oda sahibi) form', async () => {
    const api = await startApp();
    route = (_m, p) => (p === '/api/rooms/open-check' ? { body: { ok: false, ...REFUSAL, error: undefined } } : { body: { user: USER, session: 's-1', isNew: false } });
    assert.equal(wealthNeedOf(await api.roomOpenCheck())?.need, 12);
    route = (_m, p) => (p === '/api/rooms/open-check' ? { body: { ok: true } } : { body: { user: USER, session: 's-1', isNew: false } });
    assert.equal(wealthNeedOf(await api.roomOpenCheck()), null);
  });

  test('başka ret ya da bozuk cevap pencere değildir; puan yoksa seviyeyle ilerler', () => {
    assert.equal(roomWealthRefusal({ status: 400, data: REFUSAL }), null);
    assert.equal(roomWealthRefusal({ status: 403, data: { code: 'muted' } }), null);
    assert.equal(roomWealthRefusal(new Error('ağ')), null);
    assert.equal(wealthNeedOf({ code: 'room_wealth', need: 0 }), null);
    const n = wealthNeedOf({ code: 'room_wealth', need: 10, have: 5 })!;
    assert.deepEqual(n, { need: 10, have: 5, points: null, needPoints: null });
    assert.equal(wealthProgress(n), 0.5);
    assert.equal(wealthNeedText(n).points, null);
    assert.equal(wealthProgress({ need: 10, have: 3, points: 99999, needPoints: 100 }), 1);
  });
});
