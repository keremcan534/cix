/// <reference types="node" />
// "Hesabı sil": the 7 days an account waits (lib/delete-wait, docs/HESAP_SILME.md). What the screen says about the time
// left, what a server's answer must hold to open that screen, and the calls: every sign-in asks first, the key goes
// back once, and the phone remembers how the person had signed in.
import { register } from 'node:module';
import { beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';

register('./api-stub-hooks.mjs', import.meta.url);
process.env.EXPO_PUBLIC_API_URL = 'http://api.test';

const { deletedText, pendingFrom, waitTitle } = await import('@/lib/delete-wait');
const DAY = 86_400_000;
const NOW = Date.parse('2026-12-24T09:00:00Z');
const at = (ms: number) => new Date(NOW + ms).toISOString();

describe('Silinmeye kalan süre', () => {
  test('gün yukarı yuvarlanır; son gün ayrıca söylenir', () => {
    assert.equal(waitTitle(at(7 * DAY - 1000), NOW), 'Hesabın 7 gün sonra silinecek');
    assert.equal(waitTitle(at(4.2 * DAY), NOW), 'Hesabın 5 gün sonra silinecek');
    assert.equal(waitTitle(at(DAY + 1000), NOW), 'Hesabın 2 gün sonra silinecek');
    assert.equal(waitTitle(at(DAY), NOW), 'Hesabın 24 saat içinde silinecek');
    assert.equal(waitTitle(at(-5000), NOW), 'Hesabın 24 saat içinde silinecek');
  });

  test('okunamayan tarihte gün uydurulmaz', () => {
    for (const bad of [undefined, null, '', 'yarın', 5, {}]) assert.equal(waitTitle(bad, NOW), 'Hesabın silinmeyi bekliyor', String(bad));
  });

  test('silme isteğinden sonra: bekleyen sunucu günü söyler, eski sunucu hemen sildiğini', () => {
    assert.equal(deletedText({ deleted: true, eraseAt: at(7 * DAY - 1000) }, NOW).title, 'Hesabın 7 gün sonra silinecek');
    for (const old of [{ deleted: true }, { deleted: true, eraseAt: null }, { deleted: true, eraseAt: 'x' }]) assert.equal(deletedText(old, NOW).title, 'Hesabın silindi');
  });
});

describe('Sunucunun "silinmeyi bekliyor" yanıtı', () => {
  const good = { code: 'delete_pending', eraseAt: at(3 * DAY), serverNow: at(0), restoreToken: 'a'.repeat(43) };
  test('anahtarı olan yanıt ekranı açar; eksik ya da bozuk olan açmaz', () => {
    assert.deepEqual(pendingFrom(good, 'phone'), { eraseAt: good.eraseAt, now: NOW, restoreToken: good.restoreToken, provider: 'phone' });
    for (const bad of [null, {}, { ...good, code: 'account_banned' }, { ...good, restoreToken: undefined }, { ...good, restoreToken: '' }, { ...good, restoreToken: 5 }]) assert.equal(pendingFrom(bad, 'phone'), null);
  });
  test('sunucu saati yoksa telefonunki kullanılır', () => {
    const p = pendingFrom({ ...good, serverNow: undefined }, 'google');
    assert.ok(p && Math.abs(p.now - Date.now()) < 5000);
  });
});

describe('Sunucuya giden istekler', () => {
  type Seen = { path: string; method: string; body: Record<string, unknown> | undefined };
  const store = ((globalThis as { __asyncStore?: Map<string, string> }).__asyncStore ??= new Map<string, string>());
  const USER = { id: 'u-1', name: 'Ali', coins: 0, diamonds: 0, createdAt: '2026-01-01' };
  let seen: Seen[] = [];
  let reply: { status: number; body: unknown } = { status: 200, body: {} };
  let api: typeof import('@/lib/api');
  beforeEach(async () => {
    seen = [];
    store.clear();
    reply = { status: 200, body: { session: 's'.repeat(43), user: USER, isNew: false } };
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      seen.push({ path: new URL(String(input)).pathname, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return new Response(JSON.stringify(reply.body), { status: reply.status });
    }) as typeof fetch;
    api = await import('@/lib/api');
  });

  test('her giriş önce sorulmasını ister', async () => {
    await api.otpVerify('+905320000000', '123456', 'c');
    await api.passwordSignIn('10100007', 'Mavi-kedi 47');
    await api.emailVerify('a@b.test', '123456', 'c');
    await api.googleSignIn('t');
    await api.appleSignIn('t', 'n', '');
    const asked = seen.filter((s) => s.path.startsWith('/api/auth/'));
    assert.deepEqual(asked.map((s) => [s.path, s.body?.askRestore]), ['otp/verify', 'password', 'email/verify', 'google', 'apple'].map((p) => [`/api/auth/${p}`, true]));
  });

  test('Hesabımı geri al: anahtar gider, oturum ve giriş yolu telefonda kalır', async () => {
    const r = await api.restoreAccount('k'.repeat(43), 'google', 'Android');
    assert.equal(r.user.id, 'u-1');
    const s = seen.at(-1)!;
    assert.deepEqual([s.method, s.path, s.body?.restoreToken], ['POST', '/api/auth/restore', 'k'.repeat(43)]);
    assert.equal(await api.signedInWithGoogle(), true);
  });

  test('silme isteği sunucunun yanıtını verir', async () => {
    reply = { status: 200, body: { deleted: true, eraseAt: at(7 * DAY) } };
    assert.equal((await api.deleteAccount()).eraseAt, at(7 * DAY));
  });
});
