/// <reference types="node" />
// lib/router: a navigation asked for while Expo Router's router isn't bound waits instead of throwing "The imperative
// router is unavailable before the first render has finished." (17 Dec 2026: after Android ended the app's Activity in
// the background, coming back showed the root error screen "Bir şeyler ters gitti" with that message.)
//
// Elle yeniden üretme (Android): Ayarlar › Geliştirici seçenekleri › "Etkinlikleri saklama" açık; uygulamayı aç, bir
// odaya gir ya da bir bildirim bekle, ana ekrana çık, geri dön / bildirime dokun. Eski sürüm: hata ekranı. Bu sürüm:
// uygulama kaldığı yerden açılır, bildirimin sayfası açılır.
import { register } from 'node:module';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

register('./live-stub-hooks.mjs', import.meta.url, { data: ['react-native', 'expo-router'] });

type Stub = { push: (to: unknown) => void; replace: (to: unknown) => void; back: () => void; canGoBack?: () => boolean };
const expo = (await import('expo-router')) as unknown as { router: Stub };
const { router, setNavigationReady, waitingNavigations, isRouterNotReady } = await import('@/lib/router');

const NOT_READY = 'The imperative router is unavailable before the first render has finished.';
const pushes = () => ((globalThis as { __routerPushes?: unknown[] }).__routerPushes ??= []);
const bound = expo.router.push;
// Expo Router's own behaviour between the tree's unmount and the bridge binding it again (global-state/router.js).
const unbind = () => {
  expo.router.push = () => {
    throw new Error(NOT_READY);
  };
  expo.router.canGoBack = () => {
    throw new Error(NOT_READY);
  };
};
const bind = () => {
  expo.router.push = bound;
  expo.router.canGoBack = () => true;
};
const reset = () => {
  bind();
  setNavigationReady(true);
  pushes().length = 0;
};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('lib/router: gezinme hazır değilken çağrı bekler', () => {
  test('hazırken çağrı hemen gider', () => {
    reset();
    router.push('/bildirimler');
    assert.deepEqual(pushes(), ['/bildirimler']);
    assert.equal(waitingNavigations(), 0);
  });

  test('"Etkinlikleri saklama": ağaç kapalıyken gelen çağrılar (AppState active, bildirim dokunuşu) atmaz, sırayla bekler', () => {
    reset();
    // Android ended the Activity: the React tree unmounts, the router is unbound, JS (and its listeners) goes on.
    setNavigationReady(false);
    unbind();
    assert.doesNotThrow(() => router.push('/oda/1'));
    assert.doesNotThrow(() => router.push('/sohbet/2'));
    assert.equal(router.canGoBack(), false);
    assert.deepEqual(pushes(), []);
    assert.equal(waitingNavigations(), 2);
    // The Activity is back: the container binds the router, then the root navigation has its state.
    bind();
    setNavigationReady(true);
    assert.deepEqual(pushes(), ['/oda/1', '/sohbet/2']);
    assert.equal(waitingNavigations(), 0);
  });

  test('bayrağın görmediği bir boşlukta da (bağlanmamış router) hata yerine bekler ve kendisi tekrar dener', async () => {
    reset();
    unbind();
    assert.doesNotThrow(() => router.push('/tanis'));
    assert.equal(waitingNavigations(), 1);
    bind();
    await wait(250);
    assert.deepEqual(pushes(), ['/tanis']);
    assert.equal(waitingNavigations(), 0);
  });

  test('bekleyen varken yeni çağrı sırayı bozmaz', () => {
    reset();
    setNavigationReady(false);
    router.push('/a');
    setNavigationReady(true);
    assert.deepEqual(pushes(), ['/a']);
    router.push('/b');
    assert.deepEqual(pushes(), ['/a', '/b']);
  });

  test('30 sn\'den eski bekleyen yönlendirme atılır (kullanıcı artık beklemiyor)', () => {
    reset();
    setNavigationReady(false);
    const now = Date.now;
    try {
      Date.now = () => now() - 60_000;
      router.push('/eski');
      Date.now = now;
      router.push('/yeni');
      setNavigationReady(true);
    } finally {
      Date.now = now;
    }
    assert.deepEqual(pushes(), ['/yeni']);
  });

  test('başka bir hata eskisi gibi çağırana gider', () => {
    reset();
    expo.router.push = () => {
      throw new Error('GO_BACK was not handled');
    };
    assert.throws(() => router.push('/x'), /GO_BACK/);
    assert.equal(waitingNavigations(), 0);
    bind();
  });

  test('isRouterNotReady yalnızca Expo Router\'ın bu hatasını tanır', () => {
    assert.equal(isRouterNotReady(new Error(NOT_READY)), true);
    assert.equal(isRouterNotReady(new Error('başka')), false);
    assert.equal(isRouterNotReady(NOT_READY), false);
  });
});

describe('uygulama router\'ı yalnızca lib/router\'dan alır', () => {
  const srcDir = resolve(import.meta.dirname, '../src');
  const files: string[] = [];
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.tsx?$/.test(name)) files.push(p);
    }
  };
  walk(srcDir);

  test("hiçbir dosya router / useRouter'ı 'expo-router'dan almaz (lib/router dışında)", () => {
    const bad = files.filter((f) => {
      if (relative(srcDir, f).replace(/\\/g, '/') === 'lib/router.ts') return false;
      const s = readFileSync(f, 'utf8');
      return [...s.matchAll(/import\s*\{([^}]*)\}\s*from\s*'expo-router'/g)].some((m) =>
        m[1].split(',').some((x) => ['router', 'useRouter'].includes(x.trim())),
      );
    });
    assert.deepEqual(bad.map((f) => relative(srcDir, f)), []);
  });

  test('kök layout gezinmenin hazır olduğunu bildirir; kök hata ekranı bu hatada kendiliğinden yeniden dener', () => {
    const layout = readFileSync(join(srcDir, 'app/_layout.tsx'), 'utf8');
    assert.match(layout, /useRootNavigationState\(\)\?\.key/);
    assert.match(layout, /setNavigationReady\(true\)/);
    assert.match(layout, /return \(\) => setNavigationReady\(false\)/);
    const crash = readFileSync(join(srcDir, 'components/crash-screen.tsx'), 'utf8');
    assert.match(crash, /isRouterNotReady\(error\)/);
  });
});
