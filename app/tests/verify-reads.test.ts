/// <reference types="node" />
// Kimlik Doğrulamam reads the server once per opening (lib/live/verify useVerifyState). From #227 (26 Nov 2026) until
// 5 Dec 2026 it read in an endless loop while open: the store builds updateMe again on every draw (store.tsx), the
// screen's read depended on it, and every answer called it, so every answer drew the whole app again and read again;
// with a check left open, or back from the provider's page, each round also asked the provider (POST
// /api/verify/refresh). The store here is a stand-in built the same way; lib/api is the real one against a fake server
// (tests/api-stub-hooks.mjs, tests/live-stub-hooks.mjs); React runs under Node (tests/react-root.mjs).
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import type { ReactNode } from 'react';

register('./api-stub-hooks.mjs', import.meta.url);
register('./live-stub-hooks.mjs', import.meta.url, { data: ['react-native', '@/lib/live'] });
process.env.EXPO_PUBLIC_API_URL = 'http://api.test';

type Check = { id: number; kind: 'id' | 'face'; status: 'pending' | 'approved' | 'review' | 'declined' | 'expired' };
const CONSENT = { version: 'v1', title: 'Aydınlatma metni', lines: ['Bir satır.'], accept: 'Okudum, onaylıyorum.' };
let server: { verified: boolean; kinds: ('id' | 'face')[]; id: Check | null; face: Check | null };
let seen: string[] = [];
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const path = new URL(String(input)).pathname;
  seen.push(`${init?.method ?? 'GET'} ${path}`);
  const body =
    path === '/api/verify'
      ? { on: { id: true, face: true }, ...server, idVerified: false, payoutNeedsId: false, consent: { id: CONSENT, face: CONSENT }, womanVerified: false, womanNeeded: false, womanVerifyFrom: null }
      : {};
  return new Response(JSON.stringify(body), { status: 200 });
}) as typeof fetch;

const { createContext, createElement, useContext, useEffect, useState } = await import('react');
const { mount } = await import('./react-root.mjs');
const verify = await import('@/lib/live/verify');
const appState = (globalThis as unknown as { __appState: { change: (state: string) => void } }).__appState;

type Me = { verified: boolean };
const ME: Me = { verified: false };
let updates = 0;
const Store = createContext<{ me: Me; updateMe: (patch: Partial<Me>) => void } | null>(null);
/** As store.tsx's AppProvider: its value, updateMe with it, is built again on every draw, and an update always sets a
 *  new object, so the whole app draws again. */
function App({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me>(() => ({ ...ME }));
  const value = {
    me,
    updateMe: (patch: Partial<Me>) => {
      updates++;
      Object.assign(ME, patch);
      setMe({ ...ME });
    },
  };
  return createElement(Store.Provider, { value }, children);
}
let screen: ReturnType<typeof verify.useVerifyState> | null = null;
/** Kimlik Doğrulamam as app/kimlik-dogrulama.tsx calls the hook; the test reads what it shows after each draw. */
function Screen({ live, status }: { live: boolean; status?: string }) {
  const { me, updateMe } = useContext(Store)!;
  const shown = verify.useVerifyState(live, status, me.verified, (verified) => updateMe({ verified }));
  useEffect(() => {
    screen = shown;
  });
  return null;
}
const draw = (status?: string, live = true) => createElement(App, null, createElement(Screen, status === undefined ? { live } : { live, status }));

const READ = 'GET /api/verify';
const REFRESH = 'POST /api/verify/refresh';
const count = (what: string) => seen.filter((s) => s === what).length;
/** Lets React run its effects and anything they started reach the fake server (a loop shows up here). */
const quiet = () => new Promise((r) => setTimeout(r, 250));
/** Waits until `ok()` holds: the answers are real promises, and a busy machine may take a while (at most 5 s). */
async function until(ok: () => boolean, what: () => string) {
  for (const end = Date.now() + 5_000; !ok(); await new Promise((r) => setTimeout(r, 5))) {
    if (Date.now() > end) assert.fail(`5 saniyede olmadı: ${what()}`);
  }
}
/** Waits until the screen made `reads` reads and `refreshes` provider asks, then a while more: it must make no other. */
async function reach(reads: number, refreshes: number, what: string) {
  await until(() => count(READ) >= reads && count(REFRESH) >= refreshes, () => `${what} (${count(READ)} okuma, ${count(REFRESH)} sorma)`);
  await quiet();
  assert.deepEqual([count(READ), count(REFRESH)], [reads, refreshes], `${what}: [okuma, sorma]`);
}

let root: { update: (el: unknown) => void; unmount: () => void } | null = null;
beforeEach(() => {
  seen = [];
  updates = 0;
  ME.verified = false;
  screen = null;
  server = { verified: false, kinds: ['face'], id: null, face: null };
});
afterEach(async () => {
  root?.unmount();
  root = null;
  await quiet();
});

test('bir açılış bir okuma: cevap rozeti değiştirse de ekran sunucuyu bir kez okur', async () => {
  server.verified = true;
  root = mount(draw());
  await until(() => !!screen?.loaded && ME.verified, () => 'cevap gösterilir');
  await reach(1, 0, 'açık ekran bir kez okur, durmadan okumaz');
  assert.equal(screen?.state?.verified, true);
  assert.equal(ME.verified, true, 'Ben sekmesindeki rozet sunucunun cevabına uyar');
  assert.equal(updates, 1, 'uygulama bir kez güncellenir');
});

test('rozet değişmediyse uygulamanın geri kalanı yeniden çizilmez', async () => {
  ME.verified = true;
  server.verified = true;
  root = mount(draw());
  await until(() => !!screen?.loaded, () => 'cevap gösterilir');
  await reach(1, 0, 'bir okuma');
  assert.equal(updates, 0, 'aynı rozet için updateMe çağrılmaz');
});

test('sağlayıcının sayfasından dönüş (?status=): her tür için sağlayıcı bir kez sorulur', async () => {
  server.kinds = ['id', 'face'];
  server.face = { id: 7, kind: 'face', status: 'approved' };
  server.verified = true;
  root = mount(draw('Approved'));
  await until(() => updates >= 1, () => 'rozet güncellenir');
  await reach(3, 2, 'açılışta bir okuma; iki tür için birer sorma ve ardından birer okuma');
  assert.equal(updates, 1, 'üç cevap, bir güncelleme');
});

test('yarım kalan kontrol: yalnız o tür bir kez sorulur', async () => {
  server.face = { id: 8, kind: 'face', status: 'pending' };
  root = mount(draw());
  await reach(2, 1, 'yüz doğrulaması bir kez sorulur');
});

test('sağlayıcının bağlantısı başka bir sonuçla geri getirirse bir kez daha okunur', async () => {
  root = mount(draw('In Progress'));
  await reach(2, 1, 'ilk dönüş');
  root.update(draw('Approved'));
  await reach(4, 2, 'ikinci dönüş');
});

test('açılan sayfadan uygulamaya dönünce o tür bir kez sorulur', async () => {
  root = mount(draw());
  await until(() => !!screen?.loaded, () => 'ekran açıldı');
  await reach(1, 0, 'açılış');
  screen!.pageOpened('face');
  appState.change('background');
  appState.change('active');
  await reach(2, 1, 'dönüşte bir sorma');
  appState.change('background');
  appState.change('active');
  await quiet();
  assert.deepEqual([count(READ), count(REFRESH)], [2, 1], 'sayfa açılmadan dönüş sormaz');
});

test('demo sürümünde (sunucu yok) hiç okumaz', async () => {
  root = mount(draw(undefined, false));
  await quiet();
  assert.deepEqual(seen, []);
});

test('ekran okumayı bu kancadan yapar, kendi başına okumaz', () => {
  const src = readFileSync(resolve(import.meta.dirname, '../src/app/kimlik-dogrulama.tsx'), 'utf8');
  assert.match(src, /useVerifyState\(live, params\.status, me\.verified, \(verified\) => updateMe\(\{ verified \}\)\)/);
  assert.doesNotMatch(src, /loadVerify|refreshVerify|useEffect/);
});
