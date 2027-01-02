// Google ölçümü (lib/google-measure-core, modules/similar-google-measure): what Google is told and when, with a pretend
// sender and server; then the promises of the native side and the wiring, read from their files.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

import { KEYS, TEN_MIN_MS, bindMeasure, createGoogleMeasure, createRoomMeter, noteMeasure, type MeteredRoom, type TopupAnswer } from '@/lib/google-measure-core';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

/** A phone: `saved` outlives the app, `launch` opens it again. `sent` is everything that reached Google's side. */
function phone(saved = new Map<string, string>()) {
  let refs = 0;
  const p = {
    saved,
    sent: [] as string[],
    asked: [] as { ref: string; age: number }[],
    ready: true,
    user: 'a' as string | null,
    now: 1_800_000_000_000,
    fail: new Set<string>(),
    answer: (async () => ({ first: false, over: false })) as (ref: string) => Promise<TopupAnswer>,
    launch: () =>
      createGoogleMeasure({
        sender: {
          ready: () => p.ready,
          allow: async (on) => {
            if (p.fail.has('allow')) throw new Error('olmadı');
            p.sent.push(on ? 'on' : 'off');
            return on;
          },
          log: async (name, kind) => {
            if (p.fail.has('log')) throw new Error('olmadı');
            p.sent.push(kind ? `${name}:${kind}` : name);
            return true;
          },
        },
        store: {
          get: async (k) => saved.get(k) ?? null,
          set: async (k, v) => {
            if (p.fail.has('set')) throw new Error('yazılmadı');
            saved.set(k, v);
          },
        },
        askTopup: async (ref, age) => {
          p.asked.push({ ref, age });
          return p.answer(ref);
        },
        me: () => p.user,
        newRef: () => `ref-${++refs}-${Math.random()}`,
        now: () => p.now,
      }),
  };
  return p;
}
const measuring = async () => {
  const p = phone();
  const m = p.launch();
  await m.boot();
  await m.setAllowed(true);
  p.sent.length = 0;
  return { p, m };
};
const count = (p: { sent: string[] }, name: string) => p.sent.filter((s) => s === name).length;

describe('Google ölçümü: izin', () => {
  test('izin yokken hiçbir çağrı gitmez, sunucuya da sorulmaz; sonradan verilen izin eskileri göndermez', async () => {
    const p = phone();
    const m = p.launch();
    await m.boot();
    m.note('room_join');
    await m.signedIn('a', true);
    await m.checkTopup();
    assert.deepEqual([m.offered(), m.allowed(), p.sent, p.asked], [true, false, [], []]);
    await m.setAllowed(true);
    assert.deepEqual(p.sent, ['on']);
  });

  test('Firebase dosyası olmayan derlemede sorulmaz ve başlamaz', async () => {
    const p = phone();
    p.ready = false;
    p.saved.set(KEYS.consent, '{"on":true,"at":1}');
    const m = p.launch();
    await m.boot();
    await m.setAllowed(true);
    m.note('room_join');
    await m.checkTopup();
    assert.deepEqual([m.offered(), m.allowed(), p.sent, p.asked], [false, false, [], []]);
  });

  test('izin hatırlanır; geri alınınca sıradaki olay da gitmez, sonraki açılışta başlamaz', async () => {
    const { p, m } = await measuring();
    const again = p.launch();
    await again.boot();
    assert.equal(again.allowed(), true);
    m.note('room_join');
    await m.setAllowed(false);
    m.note('room_join');
    await m.signedIn('b', true);
    assert.equal(count(p, 'room_join'), 0);
    assert.equal(p.sent.at(-1), 'off');
    p.sent.length = 0;
    const last = p.launch();
    await last.boot();
    assert.deepEqual([last.allowed(), p.sent], [false, []]);
  });

  test('saklanamayan izin kullanılmaz; gönderici hatası uygulamaya ulaşmaz', async () => {
    const p = phone();
    const m = p.launch();
    await m.boot();
    p.fail.add('set');
    await m.setAllowed(true);
    assert.deepEqual([m.allowed(), p.sent], [false, []]);
    const b = await measuring();
    b.p.fail.add('log');
    b.m.note('coin_store_view');
    await b.m.signedIn('x', true);
    bindMeasure(() => {
      throw new Error('olmadı');
    });
    noteMeasure('gift_sent', 'paid');
    bindMeasure(null);
    noteMeasure('gift_sent', 'paid');
  });
});

describe('Google ölçümü: üyelik ve ilk ödeme', () => {
  test('yeni hesap bir kez; eski hesapla giriş ve tekrar sayılmaz', async () => {
    const { p, m } = await measuring();
    await Promise.all([m.signedIn('a', true), m.signedIn('a', true)]);
    for (const isNew of [false, undefined, 1]) await m.signedIn('b', isNew);
    const again = p.launch();
    await again.boot();
    await again.signedIn('a', true);
    assert.equal(count(p, 'sign_up'), 1);
  });

  test('ilk ödeme bir kez: sunucu evet deyince gider, sonra bir daha sorulmaz', async () => {
    const { p, m } = await measuring();
    await m.checkTopup();
    assert.equal(count(p, 'sc_first_paid_topup'), 0);
    p.answer = async () => ({ first: true, over: true });
    p.now += 90_500;
    await Promise.all([m.checkTopup(), m.checkTopup()]);
    const again = p.launch();
    await again.boot();
    await again.checkTopup();
    assert.equal(count(p, 'sc_first_paid_topup'), 1);
    assert.deepEqual(p.asked.map((x) => x.age), [0, 90]);
    assert.equal(new Set(p.asked.map((x) => x.ref)).size, 1);
  });

  test('yolda kaybolan cevap aynı numarayla yeniden sorulur', async () => {
    const { p, m } = await measuring();
    p.answer = async () => {
      throw new Error('ağ koptu');
    };
    await m.checkTopup();
    p.answer = async () => ({ first: true, over: true });
    const again = p.launch();
    await again.boot();
    await again.checkTopup();
    assert.equal(p.asked[0].ref, p.asked[1].ref);
    assert.equal(count(p, 'sc_first_paid_topup'), 1);
  });

  test('eski alıcı ya da başka telefonun söylediği: gitmez, bir daha sorulmaz; hesap değişirse cevap ona yazılmaz', async () => {
    const { p, m } = await measuring();
    p.answer = async () => ({ first: false, over: true });
    await m.checkTopup();
    await m.checkTopup();
    assert.equal(p.asked.length, 1);
    p.user = 'b';
    p.answer = async () => {
      p.user = 'c';
      return { first: true, over: true };
    };
    await m.checkTopup();
    assert.equal(count(p, 'sc_first_paid_topup'), 0);
    p.user = null;
    await m.checkTopup();
    assert.equal(p.asked.length, 2);
  });

  test('"gitti" işareti yazılamazsa gönderilmez', async () => {
    const { p, m } = await measuring();
    p.answer = async () => {
      p.fail.add('set');
      return { first: true, over: true };
    };
    await m.checkTopup();
    assert.equal(count(p, 'sc_first_paid_topup'), 0);
  });
});

describe('Google ölçümü: oda', () => {
  /** A clock whose timers run as it moves. */
  function room() {
    const r = {
      t: 0,
      on: true,
      got: [] as string[],
      timers: new Map<number, { at: number; fn: () => void }>(),
      go(s: number) {
        const end = r.t + s * 1000;
        for (;;) {
          const next = [...r.timers].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
          if (!next) break;
          r.timers.delete(next[0]);
          r.t = next[1].at;
          next[1].fn();
        }
        r.t = end;
      },
    };
    let n = 0;
    const meter = createRoomMeter({
      allowed: () => r.on,
      note: (x) => r.got.push(x),
      now: () => r.t,
      wait: (fn, ms) => (r.timers.set(++n, { at: r.t + ms, fn }), n),
      stop: (i) => void r.timers.delete(i as number),
    });
    const at = (status: string, startedAt = 1, roomId = 'oda') => meter.see({ roomId, startedAt, status });
    return { r, meter, at };
  }

  test('599 saniyede 10 dakika yok, 600’de bir kez var', () => {
    const { r, at } = room();
    at('connecting');
    assert.deepEqual(r.got, []);
    at('connected');
    at('connected');
    r.go(599);
    at('connected');
    assert.deepEqual(r.got, ['room_join']);
    r.go(1);
    r.go(5000);
    at('ended');
    assert.deepEqual(r.got, ['room_join', 'room_10min']);
    assert.equal(r.timers.size, 0);
  });

  test('yeniden bağlanma yeni giriş değildir ve kopuk süre sayılmaz', () => {
    const { r, at } = room();
    at('connected');
    r.go(300);
    at('reconnecting');
    r.go(2000);
    at('disconnected');
    at('connected');
    r.go(299);
    assert.deepEqual(r.got, ['room_join']);
    r.go(1);
    assert.deepEqual(r.got, ['room_join', 'room_10min']);
  });

  test('çıkıp yeniden girmek ve oda değiştirmek yeni giriştir; süreler birleşmez', () => {
    const { r, meter, at } = room();
    at('connected', 1);
    r.go(400);
    meter.see(null);
    at('connected', 2);
    r.go(400);
    at('connecting', 3, 'öbür');
    at('connected', 3, 'öbür');
    r.go(400);
    assert.deepEqual(r.got, ['room_join', 'room_join', 'room_join']);
  });

  test('geç kalan sayaç: telefon uyuduysa dönüşte bir kez sayılır', () => {
    const { r, at } = room();
    at('connected');
    r.t += 900_000;
    at('ended');
    assert.deepEqual(r.got, ['room_join', 'room_10min']);
  });

  test('izin yokken sayılmaz; odadayken verilen izin süreyi o andan başlatır ve girişi sonradan söylemez', () => {
    const { r, meter, at } = room();
    const s: MeteredRoom = { roomId: 'oda', startedAt: 1, status: 'connected' };
    r.on = false;
    at('connected');
    r.go(900);
    assert.deepEqual(r.got, []);
    r.on = true;
    meter.resume(s);
    r.go(599);
    at('connected');
    assert.deepEqual(r.got, []);
    r.go(1);
    assert.deepEqual(r.got, ['room_10min']);
    r.on = false;
    meter.see(null);
    assert.equal(r.timers.size, 0);
  });

  test('sınır 600 saniyedir', () => assert.equal(TEN_MIN_MS, 600_000));
});

describe('Google ölçümü: bağlantılar', () => {
  const kotlin = read('../modules/similar-google-measure/android/src/main/java/expo/modules/similargooglemeasure/GoogleMeasure.kt');
  const files = readdirSync(new URL('../src', import.meta.url), { recursive: true, encoding: 'utf8' })
    .map((f) => f.replaceAll('\\', '/'))
    .filter((f) => /\.tsx?$/.test(f));
  const where = (re: RegExp) => files.filter((f) => re.test(read(`../src/${f}`))).sort();

  test('satın alma olayı hiçbir yerden elle gönderilmez; gelir, kişi ve oda bilgisi yok', () => {
    assert.doesNotMatch(kotlin, /"(in_app_)?purchase"|Event\.|setUserId|setUserProperty|Param\.|putDouble|putLong|"(value|currency)"/);
    assert.deepEqual([...kotlin.matchAll(/putString\("([^"]+)"/g)].map((m) => m[1]), ['gift_kind']);
    const names = kotlin.match(/EVENTS = setOf\(([^)]*)\)/)![1];
    assert.deepEqual([...names.matchAll(/"([^"]+)"/g)].map((m) => m[1]).sort(), ['begin_checkout', 'coin_store_view', 'gift_sent', 'room_10min', 'room_join', 'sc_first_paid_topup', 'sign_up']);
  });

  test('izin verilene dek kapalı; kişiye özel reklam hep kapalı', () => {
    const manifest = read('../modules/similar-google-measure/android/src/main/AndroidManifest.xml');
    const off = [...manifest.matchAll(/android:name="([^"]+)" android:value="false"/g)].map((m) => m[1]);
    assert.deepEqual(off.sort(), [
      'firebase_analytics_collection_enabled',
      'google_analytics_automatic_screen_reporting_enabled',
      'google_analytics_default_allow_ad_personalization_signals',
      'google_analytics_default_allow_ad_storage',
      'google_analytics_default_allow_ad_user_data',
      'google_analytics_default_allow_analytics_storage',
    ]);
    assert.match(kotlin, /AD_PERSONALIZATION to ConsentStatus\.DENIED/);
  });

  test('ölçüm sürümü, bildirimlerin Firebase sürümüyle eştir', () => {
    assert.match(read('../modules/similar-google-measure/android/build.gradle'), /firebase-analytics:23\.0\.0'/);
    assert.match(read('../node_modules/expo-notifications/android/build.gradle'), /firebase-messaging:25\.0\.1'/);
  });

  test('her olay yalnız kendi yerinden haber verir', () => {
    assert.deepEqual(where(/noteMeasure\('coin_store_view'\)/), ['app/cuzdan.tsx']);
    assert.deepEqual(where(/noteMeasure\('begin_checkout'\)/), ['lib/live/billing-choice.ts', 'lib/live/billing.ts']);
    assert.deepEqual(where(/noteMeasure\('gift_sent'/), ['lib/live/backpack.ts', 'lib/live/index.ts', 'lib/live/lucky.ts']);
    for (const f of ['backpack', 'index', 'lucky']) assert.match(read(`../src/lib/live/${f}.ts`), /if \(!r\.replay\) noteMeasure\('gift_sent', '(paid|free)'\)/);
    assert.equal(read('../src/lib/live/account.ts').match(/googleMeasure\.signedIn\(\w+\.id, isNew\)/g)?.length, 3);
    assert.deepEqual(where(/checkTopup\(\)/), ['lib/google-measure.ts', 'lib/live/billing-choice.ts', 'lib/live/billing.ts']);
  });
});
