// Reklam ölçümü (lib/ad-measure-core, modules/similar-ad-measure): what TikTok is told and when, with a pretend sender;
// then the promises of the native side and the build, read from their files.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';

import { INSTALL_WINDOW_MS, KEYS, createAdMeasure, type AdSender } from '@/lib/ad-measure-core';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

/** A phone: `saved` outlives the app, `launch` opens it again. `sent` is everything that reached TikTok's side. */
function phone({ ready = true, fresh = true }: { ready?: boolean; fresh?: boolean } = {}) {
  const saved = new Map<string, string>();
  const p = {
    saved,
    sent: [] as string[],
    ready,
    fresh,
    now: 1_800_000_000_000,
    fail: new Set<string>(),
    launch() {
      const act = async (name: string) => {
        if (p.fail.has(name.split(':')[0])) throw new Error(`${name} olmadı`);
        p.sent.push(name);
      };
      const sender: AdSender = {
        ready: () => p.ready,
        freshInstall: () => p.fresh,
        start: async (install) => (await act(install ? 'start:install' : 'start:quiet'), true),
        registration: async () => (await act('registration'), true),
        stop: () => act('stop'),
      };
      const store = {
        get: async (k: string) => {
          if (p.fail.has('get')) throw new Error('okunmadı');
          return saved.get(k) ?? null;
        },
        set: async (k: string, v: string) => {
          if (p.fail.has('set')) throw new Error('yazılmadı');
          saved.set(k, v);
        },
      };
      return createAdMeasure({ sender, store, now: () => p.now });
    },
  };
  return p;
}

const registrations = (p: { sent: string[] }) => p.sent.filter((s) => s === 'registration').length;

describe('Reklam ölçümü: izin', () => {
  test('hiç sorulmadıysa ve izin verilmediyse TikTok’a hiçbir çağrı gitmez, sonraya da saklanmaz', async () => {
    const p = phone();
    const m = p.launch();
    await m.boot();
    await m.signedIn('a', true);
    assert.deepEqual([m.offered(), m.allowed(), p.sent], [true, false, []]);
    assert.equal(p.saved.has(KEYS.done), false);
    // Allowed later: the account opened before is not reported afterwards.
    await m.setAllowed(true);
    assert.deepEqual(p.sent, ['start:install']);
  });

  test('anahtarsız derlemede sorulmaz, telefona not da düşmez, kayıtlı izin olsa bile başlamaz', async () => {
    const p = phone({ ready: false });
    p.saved.set(KEYS.consent, 'on');
    const m = p.launch();
    await m.boot();
    await m.setAllowed(true);
    await m.signedIn('a', true);
    assert.deepEqual([m.offered(), m.allowed(), p.sent, [...p.saved.keys()]], [false, false, [], [KEYS.consent]]);
  });

  test('izin hatırlanır; geri alınınca hemen durur, sonraki açılışta da başlamaz', async () => {
    const p = phone();
    let m = p.launch();
    await m.boot();
    await m.setAllowed(true);
    m = p.launch();
    await m.boot();
    assert.equal(m.allowed(), true);
    await m.setAllowed(false);
    await m.signedIn('a', true);
    assert.deepEqual(p.sent, ['start:install', 'start:install', 'stop']);
    m = p.launch();
    await m.boot();
    await m.signedIn('b', true);
    assert.equal(p.sent.length, 3);
    assert.equal(m.allowed(), false);
  });

  test('peş peşe basışta son cevap geçerli; başlarken geri alınan izin durdurur', async () => {
    const p = phone();
    const m = p.launch();
    await m.boot();
    const on = m.setAllowed(true);
    const reg = m.signedIn('a', true);
    const off = m.setAllowed(false);
    await Promise.all([on, reg, off]);
    assert.equal(registrations(p), 0);
    assert.equal(p.saved.get(KEYS.consent), 'off');
    assert.notEqual(p.sent.at(-1), 'start:install');
    await Promise.all([m.setAllowed(true), m.setAllowed(false), m.setAllowed(true)]);
    await m.signedIn('b', true);
    assert.deepEqual([m.allowed(), registrations(p)], [true, 1]);
  });

  test('saklanamayan izin kullanılmaz', async () => {
    const p = phone();
    const m = p.launch();
    await m.boot();
    p.fail.add('set');
    await m.setAllowed(true);
    assert.deepEqual([m.allowed(), p.sent], [false, []]);
  });

  test('ekran değişikliği haberini alır', async () => {
    const m = phone().launch();
    let n = 0;
    const off = m.onChange(() => n++);
    await m.boot();
    await m.setAllowed(true);
    assert.equal(n, 2);
    off();
    await m.setAllowed(false);
    assert.equal(n, 2);
  });
});

describe('Reklam ölçümü: yükleme', () => {
  const firstStart = async (p: ReturnType<typeof phone>) => {
    const m = p.launch();
    await m.boot();
    await m.setAllowed(true);
    return p.sent[0];
  };

  test('yeni kurulum bildirilir; güncelleyen eski kullanıcı bildirilmez', async () => {
    assert.equal(await firstStart(phone()), 'start:install');
    assert.equal(await firstStart(phone({ fresh: false })), 'start:quiet');
  });

  test('eski kullanıcı sonraki sürümde de yeni sayılmaz; bir günden sonra verilen izin yükleme bildirmez', async () => {
    const p = phone({ fresh: false });
    await p.launch().boot();
    p.fresh = true;
    assert.equal(await firstStart(p), 'start:quiet');
    const late = phone();
    await late.launch().boot();
    late.now += INSTALL_WINDOW_MS;
    assert.equal(await firstStart(late), 'start:quiet');
    // A clock put back is no way round it.
    const back = phone();
    await back.launch().boot();
    back.now -= 1;
    assert.equal(await firstStart(back), 'start:quiet');
  });

  test('ilk açılış okunamıyorsa yükleme bildirilmez', async () => {
    const p = phone();
    p.saved.set(KEYS.first, 'bozuk');
    assert.equal(await firstStart(p), 'start:quiet');
  });
});

describe('Reklam ölçümü: kayıt', () => {
  const measuring = async () => {
    const p = phone();
    const m = p.launch();
    await m.boot();
    await m.setAllowed(true);
    return { p, m };
  };

  test('yeni hesap bir kez; aynı yanıt tekrar gelse de, uygulama yeniden açılsa da ikinci kez gitmez', async () => {
    const { p, m } = await measuring();
    await Promise.all([m.signedIn('a', true), m.signedIn('a', true)]);
    const again = p.launch();
    await again.boot();
    await again.signedIn('a', true);
    assert.equal(registrations(p), 1);
  });

  test('iki yeni hesap iki kayıttır', async () => {
    const { p, m } = await measuring();
    await m.signedIn('a', true);
    await m.signedIn('b', true);
    assert.equal(registrations(p), 2);
  });

  test('eski hesapla giriş, geri alınan hesap, şifreyle giriş ve eski sunucu kayıt sayılmaz', async () => {
    const { p, m } = await measuring();
    for (const isNew of [false, undefined, null, 1, 'true']) await m.signedIn('a', isNew);
    for (const id of [undefined, null, '', 7]) await m.signedIn(id, true);
    assert.equal(registrations(p), 0);
  });

  test('gönderici ya da depo hata verse de çağrı düşmez; kayıt en çok bir kez denenir', async () => {
    const { p, m } = await measuring();
    p.fail.add('registration');
    await m.signedIn('a', true);
    p.fail.clear();
    await m.signedIn('a', true);
    assert.equal(registrations(p), 0, 'kaybolabilir, iki kez sayılamaz');
    p.fail.add('set');
    await m.signedIn('b', true);
    assert.equal(registrations(p), 0, 'işaret yazılamadıysa gönderilmez');
    p.fail.clear();
    await m.signedIn('b', true);
    assert.equal(registrations(p), 1);
  });

  test('SDK başlamadıysa kayıt gönderilmez', async () => {
    const p = phone();
    p.fail.add('start');
    const m = p.launch();
    await m.boot();
    await m.setAllowed(true);
    await m.signedIn('a', true);
    assert.deepEqual(p.sent, []);
  });
});

describe('Reklam ölçümü: bağlantılar', () => {
  const kotlin = read('../modules/similar-ad-measure/android/src/main/java/expo/modules/similaradmeasure/TikTokMeasure.kt');
  const gradle = read('../modules/similar-ad-measure/android/build.gradle');

  test('yalnız sunucunun isNew dediği üç giriş yolu haber verir', () => {
    const src = read('../src/lib/live/account.ts');
    assert.equal(src.match(/adMeasure\.signedIn\(\w+\.id, isNew\)/g)?.length, 3);
    const calls: string[] = [];
    for (const f of readdirSync(new URL('../src', import.meta.url), { recursive: true, encoding: 'utf8' })) {
      if (/\.tsx?$/.test(f) && /adMeasure\.signedIn/.test(read(`../src/${f.replaceAll('\\', '/')}`))) calls.push(f.replaceAll('\\', '/'));
    }
    assert.deepEqual(calls, ['lib/live/account.ts']);
  });

  test('SDK yalnız iki olay için açılır: gerisi kapalı, test kipi ve kişi bilgisi yok', () => {
    for (const off of ['disableLaunchLogging', 'disableRetentionLogging', 'disableAutoIapTrack', 'disableAutoEnhancedDataPostbackEvent', 'disableMonitor']) {
      assert.ok(kotlin.includes(`.${off}()`), off);
    }
    assert.match(kotlin, /LogLevel\.NONE/);
    assert.doesNotMatch(kotlin, /openDebugMode|identify\(|setExternal|openLimitedDataUse|LogLevel\.(DEBUG|INFO)|android\.util\.Log/);
    assert.deepEqual([...kotlin.matchAll(/\.track\w*\(([^)]*)\)/g)].map((m) => m[1]), ['EventName.REGISTRATION']);
  });

  test('uygulama ve TikTok kimliği doğru, yazı olarak; sürüm sabit', () => {
    assert.match(kotlin, /APP_ID = "com\.similarclub\.app"/);
    assert.match(kotlin, /TIKTOK_APP_ID = "7724057122530541576"/);
    assert.deepEqual(gradle.match(/com\.github\.tiktok:[^']+/g), ['com.github.tiktok:tiktok-business-android-sdk:1.7.1']);
    assert.equal(JSON.parse(read('../app.json')).expo.android.package, 'com.similarclub.app');
    assert.match(read('../src/data/licenses.ts'), /TikTok Business SDK \(Android\)",\n\s*"version": "1\.7\.1"/);
  });

  test('anahtar yalnız derlemenin ortamından gelir; pull request derlemesine verilmez', () => {
    assert.match(gradle, /environmentVariable\('TIKTOK_APP_SECRET'\)/);
    const yml = read('../../.github/workflows/play.yml');
    const uses = yml.split('\n').filter((l) => l.includes('secrets.TIKTOK_APP_SECRET'));
    assert.equal(uses.length, 4);
    for (const l of uses) assert.ok(l.includes("github.event_name != 'pull_request' &&"), l);
    assert.equal(read('../../.github/workflows/preview.yml').includes('TIKTOK'), false);
  });

  test('adıyla kapatılan SDK alanları yayın derlemesinde adını korur', () => {
    const rules = read('../plugins/with-android-release-build.js');
    for (const [cls, field] of [['com.tiktok.TikTokBusinessSdk', 'networkSwitch'], ['com.tiktok.iap.TTInAppPurchaseWrapper', 'sBillingProxy']]) {
      assert.ok(kotlin.includes(`${cls.split('.').at(-1)}::class.java.getDeclaredField("${field}")`), field);
      assert.ok(rules.split('\n').some((l) => l.startsWith(`-keepclassmembers class ${cls} {`) && l.includes(` ${field};`)), cls);
    }
  });

  test('anahtarsız derlemeden reklam kimliği izni çıkar, anahtarlıda kalır', () => {
    const plugin = createRequire(import.meta.url)('../plugins/with-ad-measure.js') as (c: object) => { mods?: { android?: { manifest?: unknown } } };
    // The only thing it does is take the permission out of the manifest.
    assert.match(read('../plugins/with-ad-measure.js'), /withBlockedPermissions\(config, \['com\.google\.android\.gms\.permission\.AD_ID'\]\)/);
    const before = process.env.TIKTOK_APP_SECRET;
    try {
      for (const none of [undefined, '', '  ']) {
        if (none === undefined) delete process.env.TIKTOK_APP_SECRET;
        else process.env.TIKTOK_APP_SECRET = none;
        assert.ok(plugin({ name: 'x', slug: 'x', android: {} }).mods?.android?.manifest);
      }
      process.env.TIKTOK_APP_SECRET = 'deneme';
      assert.equal(plugin({ name: 'x', slug: 'x', android: {} }).mods, undefined);
    } finally {
      if (before === undefined) delete process.env.TIKTOK_APP_SECRET;
      else process.env.TIKTOK_APP_SECRET = before;
    }
    assert.ok(JSON.parse(read('../app.json')).expo.plugins.includes('./plugins/with-ad-measure'));
    assert.ok(existsSync(new URL('../modules/similar-ad-measure/expo-module.config.json', import.meta.url)));
  });
});
