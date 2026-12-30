/// <reference types="node" />
// lib/api against a fake server: a shop buy of something kept for good says so (days 0), and a device account whose
// session ended on a server where device sign-in is off is sent back to sign in (SignInAgain) instead of retrying a
// refused sign-in for ever. The phone's storage, random bytes and device signals are stand-ins (tests/api-stub-hooks.mjs).
import { register } from 'node:module';
import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';

register('./api-stub-hooks.mjs', import.meta.url);
process.env.EXPO_PUBLIC_API_URL = 'http://api.test';

type Api = typeof import('../src/lib/api.ts');
type Seen = { method: string; path: string; auth: string | null; body: Record<string, unknown> | undefined };
type Reply = { status?: number; body?: unknown };

const store = ((globalThis as { __asyncStore?: Map<string, string> }).__asyncStore ??= new Map<string, string>());
const USER = { id: 'u-1', name: 'Ali', coins: 5000, diamonds: 0, createdAt: '2026-01-01' };

let seen: Seen[] = [];
let route: (s: Seen) => Reply = () => ({ status: 404, body: { error: 'yok' } });
let fresh = 0;
const startApp = async (): Promise<Api> => import(`../src/lib/api.ts?contract=${++fresh}`);

const realFetch = globalThis.fetch;
beforeEach(() => {
  store.clear();
  store.set('similarclub:device-key', 'device-key-1');
  seen = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const s: Seen = { method: init?.method ?? 'GET', path: url.pathname, auth: headers.Authorization ?? null, body: init?.body ? JSON.parse(String(init.body)) : undefined };
    seen.push(s);
    const r = route(s);
    return new Response(JSON.stringify(r.body ?? {}), { status: r.status ?? 200 });
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

describe('Mağaza alımı', () => {
  test('süresiz eşya "days: 0" ile gider (gün göndermeyen alım derlenmiş satırı göstermiş sayılır)', async () => {
    const api = await startApp();
    route = () => ({ body: { user: USER, replay: false, economy: {} } });
    await api.shopBuy('fr-gold', 3000, 0, 'ref-1');
    await api.shopBuy('noble-2', 9000, 30, 'ref-2');
    await api.shopBuy('fr-gold', 2500, undefined, 'ref-3');
    const buys = seen.filter((s) => s.path === '/api/shop/buy').map((s) => s.body);
    assert.deepEqual(buys, [
      { sku: 'fr-gold', price: 3000, days: 0, ref: 'ref-1' },
      { sku: 'noble-2', price: 9000, days: 30, ref: 'ref-2' },
      { sku: 'fr-gold', price: 2500, ref: 'ref-3' },
    ]);
  });
});

describe('Mesaj ücreti', () => {
  test('sohbetin gösterdiği ücret mesajla gider (0 da); göstermeyen yer göndermez', async () => {
    const api = await startApp();
    route = () => ({ body: { message: { id: 1 }, replay: false } });
    await api.sendDm('u-2', 'Selam', 'ref-1', undefined, undefined, { price: 12 });
    await api.sendDm('u-2', 'Selam', 'ref-2', undefined, undefined, { price: 0 });
    await api.sendDm('u-2', 'Selam', 'ref-3');
    assert.deepEqual(
      seen.filter((s) => s.path === '/api/messages').map((s) => s.body),
      [
        { to: 'u-2', text: 'Selam', ref: 'ref-1', price: 12 },
        { to: 'u-2', text: 'Selam', ref: 'ref-2', price: 0 },
        { to: 'u-2', text: 'Selam', ref: 'ref-3' },
      ],
    );
  });

  test('değişen ücret: yeni ücret yalnız düzgün bir 409 price_changed cevabından okunur', async () => {
    const api = await startApp();
    const refusal = async (status: number, body: unknown) => {
      route = () => ({ status, body });
      return api.sendDm('u-2', 'Selam', 'ref-1', undefined, undefined, { price: 0 }).then(
        () => assert.fail('reddedilmeliydi'),
        (e: unknown) => e,
      );
    };
    const moved = await refusal(409, { error: 'Mesaj ücreti değişti: artık mesaj başı 12 jeton.', code: 'price_changed', price: 12 });
    assert.equal(api.movedPrice(moved), 12);
    assert.equal((moved as Error).message, 'Mesaj ücreti değişti: artık mesaj başı 12 jeton.');
    for (const price of ['12', -1, 1.5, null, undefined]) assert.equal(api.movedPrice(await refusal(409, { error: 'x', code: 'price_changed', price })), undefined, String(price));
    assert.equal(api.movedPrice(await refusal(409, { error: 'Yetersiz jeton', code: 'insufficient', price: 12 })), undefined);
    assert.equal(api.movedPrice(new Error('ağ yok')), undefined);
  });
});

describe('Cihaz girişi kapalı sunucu', () => {
  /** A server where S-old no longer works and device sign-in answers `dev`. */
  const server = (dev: Reply) => (s: Seen): Reply => {
    if (s.path === '/api/auth/dev') return dev;
    if (s.auth !== 'Bearer S-new') return { status: 401, body: { error: 'Oturum geçersiz veya süresi dolmuş' } };
    if (s.path === '/api/me') return { body: { user: USER } };
    return { body: {} };
  };
  const OFF: Reply = { status: 403, body: { error: 'Bu giriş yöntemi kapalı', code: 'dev_auth_off' } };
  const devCalls = () => seen.filter((s) => s.path === '/api/auth/dev').length;

  test('açılışta biten cihaz oturumu: yeniden giriş istenir, kayıtlı oturum unutulur, tek deneme', async () => {
    store.set('similarclub:api-session', 'S-old');
    const api = await startApp();
    route = server(OFF);
    await assert.rejects(api.ensureSignedIn('Ali'), (e) => e instanceof api.SignInAgain);
    assert.equal(devCalls(), 1);
    assert.equal(store.has('similarclub:api-session'), false, 'kayıtlı oturum silindi');
  });

  test('eski sunucu (kodsuz 403) aynı yoldan yeniden girişe yönlenir', async () => {
    store.set('similarclub:api-session', 'S-old');
    const api = await startApp();
    route = server({ status: 403, body: { error: 'Bu giriş yöntemi kapalı' } });
    await assert.rejects(api.ensureSignedIn('Ali'), (e) => e instanceof api.SignInAgain);
  });

  test('kullanım sırasında biten oturum: istek SignInAgain ile döner', async () => {
    store.set('similarclub:api-session', 'S-old');
    const api = await startApp();
    route = server(OFF);
    await assert.rejects(api.me(), (e) => e instanceof api.SignInAgain);
    assert.equal(devCalls(), 1);
  });

  test('yasak (kodlu 403) yeniden giriş sayılmaz; ilk giriş sunucunun kendi cümlesini görür', async () => {
    store.set('similarclub:api-session', 'S-old');
    let api = await startApp();
    const sanction = { id: 1, kind: 'ban', scope: 'account', reason: 'Kural', endsAt: null };
    route = server({ status: 403, body: { error: 'Hesabın kapatıldı', code: 'account_banned', sanction, serverNow: '2026-12-01T00:00:00Z', appealSession: null } });
    await assert.rejects(api.ensureSignedIn('Ali'), (e) => e instanceof api.ApiError && !(e instanceof api.SignInAgain) && e.status === 403);

    store.clear();
    store.set('similarclub:device-key', 'device-key-1');
    api = await startApp();
    route = server(OFF);
    await assert.rejects(api.ensureSignedIn('Ali'), (e) => e instanceof api.ApiError && !(e instanceof api.SignInAgain) && e.message === 'Bu giriş yöntemi kapalı');
  });
});

describe('Apple ile giriş', () => {
  test('token, nonce ve ilk girişteki ad gider; hesapla giriş sayılır, biten oturum cihaz anahtarına düşmez', async () => {
    const api = await startApp();
    route = (s) => (s.path === '/api/auth/apple' ? { body: { session: 'S-apple', user: USER, isNew: true } } : { body: {} });
    const r = await api.appleSignIn('a.b.c', 'nonce-123', 'Elif', 'iPhone');
    assert.equal(r.isNew, true);
    const sent = seen.find((s) => s.path === '/api/auth/apple')?.body ?? {};
    assert.deepEqual([sent.idToken, sent.nonce, sent.name, sent.deviceKey, sent.device], ['a.b.c', 'nonce-123', 'Elif', 'device-key-1', 'iPhone']);
    assert.equal(store.get('similarclub:api-session'), 'S-apple');
    assert.equal(await api.signedInWithAccount(), true);
    assert.equal(await api.signedInWithGoogle(), false);

    // Later sign-ins carry no name: none is sent.
    await api.appleSignIn('d.e.f', 'nonce-456', '', 'iPhone');
    assert.equal('name' in (seen.filter((s) => s.path === '/api/auth/apple')[1]?.body ?? {}), false);
  });
});

describe('Emülatör engeli: Play Integrity alanı', () => {
  test('sunucu istediğinde jeton girişle gider; istemediğinde alan hiç gitmez', async () => {
    const api = await startApp();
    route = (s) => (s.path === '/api/auth/google' ? { body: { session: 'S-g', user: USER, isNew: false } } : { body: {} });
    const g = globalThis as { __integrity?: unknown };
    try {
      g.__integrity = { token: 'x'.repeat(40), step: 3 };
      await api.googleSignIn('id-token', 'Pixel');
      assert.deepEqual(seen.filter((s) => s.path === '/api/auth/google').at(-1)?.body?.integrity, { token: 'x'.repeat(40), step: 3 });
      g.__integrity = undefined;
      await api.googleSignIn('id-token', 'Pixel');
      assert.equal('integrity' in (seen.filter((s) => s.path === '/api/auth/google').at(-1)?.body ?? {}), false);
    } finally {
      g.__integrity = undefined;
    }
  });
});

describe('Sıfırlanan banlı telefon: jetonlar', () => {
  const g = globalThis as { __integrity?: unknown; __markToken?: unknown };
  const registers = () => seen.filter((s) => s.path === '/api/devices/register').map((s) => s.body);
  const settle = () => new Promise((r) => setTimeout(r, 30));
  const opened = (register: Reply = { body: { device: 1 } }) => {
    store.set('similarclub:api-session', 'S1');
    route = (s) => (s.path === '/api/me' ? { body: { user: USER } } : s.path === '/api/devices/register' ? register : { body: { session: 'S-a', user: USER, isNew: false } });
  };

  test('iPhone girişi Apple jetonunu taşır', async () => {
    const api = await startApp();
    opened();
    try {
      g.__markToken = 'T'.repeat(40);
      await api.appleSignIn('a.b.c', 'nonce-1', '', 'iPhone');
      assert.equal(seen.find((s) => s.path === '/api/auth/apple')?.body?.markToken, 'T'.repeat(40));
    } finally {
      g.__markToken = undefined;
    }
  });

  test('açılış jetonu beklemez; jeton sonra gider, Android’de bir hafta yinelenmez', async () => {
    opened();
    try {
      let give!: (v: unknown) => void;
      g.__integrity = new Promise((r) => (give = r));
      await (await startApp()).ensureSignedIn('Ali');
      assert.equal(registers().length, 1, 'açılış, jeton gelmeden bitti');
      assert.equal('integrity' in registers()[0]!, false);
      give({ token: 'x'.repeat(40), step: 3 });
      await settle();
      assert.deepEqual(registers()[1]?.integrity, { token: 'x'.repeat(40), step: 3 });
      await (await startApp()).ensureSignedIn('Ali');
      await settle();
      assert.equal(registers().length, 3, 'ikinci açılışta yalnız kayıt');
    } finally {
      g.__integrity = undefined;
    }
  });

  test('jeton yoksa ikinci istek yok; Play’in hatası da gönderilmez ve haftayı başlatmaz', async () => {
    opened();
    try {
      await (await startApp()).ensureSignedIn('Ali');
      await settle();
      assert.equal(registers().length, 1);
      g.__integrity = { error: 'timeout', step: 3 };
      await (await startApp()).ensureSignedIn('Ali');
      await settle();
      assert.equal(registers().length, 2);
      assert.equal(store.has('similarclub:device-proof'), false);
    } finally {
      g.__integrity = undefined;
    }
  });
});
