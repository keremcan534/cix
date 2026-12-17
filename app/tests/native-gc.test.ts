import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

import { fxBegin, fxPlaying } from '@/lib/fx-busy';
import { BUSY_RETRY_MS, COLLECT_EVERY_MS, MIN_WORK, SETTLE_MS, startCollector, type CollectorDeps } from '@/lib/native-gc-core';

register('./native-stub-hooks.mjs', import.meta.url);
const APP = resolve(import.meta.dirname, '..');

/** A phone in a test: its clock, its idle moments and its app state are turned by hand. */
function phone(gc: (() => void) | null) {
  const ticks: (() => void)[] = [];
  const idles: (() => void)[] = [];
  const laters: { fn: () => void; ms: number }[] = [];
  const listeners: ((s: string) => void)[] = [];
  let everyMs = 0;
  let state = 'active';
  const deps: CollectorDeps = {
    gc,
    every: (fn, ms) => {
      everyMs = ms;
      ticks.push(fn);
      return () => void ticks.splice(ticks.indexOf(fn), 1);
    },
    idle: (fn) => {
      idles.push(fn);
      return () => void idles.splice(idles.indexOf(fn), 1);
    },
    after: (fn, ms) => {
      const it = { fn, ms };
      laters.push(it);
      return () => void laters.splice(laters.indexOf(it), 1);
    },
    state: () => state,
    onState: (fn) => {
      listeners.push(fn);
      return () => void listeners.splice(listeners.indexOf(fn), 1);
    },
  };
  return {
    deps,
    everyMs: () => everyMs,
    tick: () => ticks.forEach((f) => f()),
    idle: () => idles.splice(0).forEach((f) => f()),
    idlesWaiting: () => idles.length,
    /** The delayed calls waiting, with their delays; `later()` runs them. */
    laterMs: () => laters.map((x) => x.ms),
    later: () => laters.splice(0).forEach((x) => x.fn()),
    go: (next: string) => {
      state = next;
      listeners.forEach((f) => f(next));
    },
    started: () => ticks.length + listeners.length + laters.length,
  };
}

test('bellek: uygulama öndeyken dakikada bir, JS boşta kalınca toplanır', () => {
  let runs = 0;
  const p = phone(() => runs++);
  const { stop } = startCollector(p.deps);
  assert.equal(p.everyMs(), COLLECT_EVERY_MS);
  assert.ok(COLLECT_EVERY_MS >= 30_000 && COLLECT_EVERY_MS <= 120_000, String(COLLECT_EVERY_MS));
  p.tick();
  assert.equal(runs, 0, 'dakika dolunca hemen değil, boş anı beklenir');
  p.tick();
  assert.equal(p.idlesWaiting(), 1, 'bekleyen ikinci bir toplama kurulmaz');
  p.idle();
  assert.equal(runs, 1);
  p.tick();
  p.idle();
  assert.equal(runs, 2);
  stop();
  p.tick();
  p.idle();
  assert.equal(runs, 2, 'durdurulunca toplanmaz');
  assert.equal(p.started(), 0);
});

test('bellek: arka plandayken saat başı toplanmaz; arka plana geçerken bir kez toplanır', () => {
  let runs = 0;
  const p = phone(() => runs++);
  startCollector(p.deps);
  p.tick();
  p.go('background');
  assert.equal(runs, 1, 'arka plana geçiş');
  p.idle();
  assert.equal(runs, 1, 'arka plana düşen bekleyen toplama yapılmaz');
  p.tick();
  p.idle();
  assert.equal(runs, 1);
  p.go('background');
  assert.equal(runs, 1, 'zaten arka plandayken tekrar yok');
  p.go('active');
  p.tick();
  p.idle();
  assert.equal(runs, 2);
});

test('bellek: toplama olmayan yerde (web) hiçbir şey kurulmaz; hata uygulamayı durdurmaz', () => {
  const none = phone(null);
  startCollector(none.deps);
  assert.equal(none.started(), 0);
  let tries = 0;
  const bad = phone(() => {
    tries++;
    throw new Error('gc');
  });
  startCollector(bad.deps);
  bad.tick();
  assert.doesNotThrow(() => bad.idle());
  assert.doesNotThrow(() => bad.go('background'));
  assert.equal(tries, 2);
});

test('bellek: o dakika JS çalışmadıysa (ekran duruyor) toplanmaz; çalıştıysa toplanır', () => {
  let runs = 0;
  let work = 100;
  const p = phone(() => {
    runs++;
    work += 1; // a collection counts itself too
  });
  startCollector({ ...p.deps, work: () => work });
  p.tick();
  p.idle();
  assert.equal(runs, 0, 'açılıştan beri iş yok');
  work += MIN_WORK;
  p.tick();
  p.idle();
  assert.equal(runs, 1);
  work += MIN_WORK - 1;
  p.tick();
  p.idle();
  assert.equal(runs, 1, 'toplamanın kendisi ve azıcık iş sayılmaz');
  work += 1;
  p.tick();
  p.idle();
  assert.equal(runs, 1, 'her dakika kendi işine bakar: önceki dakikaların azı birikmez');
  work += MIN_WORK;
  p.tick();
  p.idle();
  assert.equal(runs, 2);
  p.go('background');
  assert.equal(runs, 3, 'arka plana geçişte iş az olsa da toplanır');
  const unknown = phone(() => runs++);
  startCollector({ ...unknown.deps, work: () => null });
  unknown.tick();
  unknown.idle();
  assert.equal(runs, 4, 'iş sayısı bilinmeyen motorda her dakika toplanır');
  const broken = phone(() => runs++);
  startCollector({
    ...broken.deps,
    work: () => {
      throw new Error('stats');
    },
  });
  broken.tick();
  assert.doesNotThrow(() => broken.idle());
  assert.equal(runs, 5);
});

test('bellek: Hermes o dakika kendi tam toplamasını yaptıysa (dolu sesli oda) bizimki yapılmaz', () => {
  let runs = 0;
  let work = 0;
  let full = 3;
  const p = phone(() => {
    runs++;
    work++;
    full++; // ours counts as a full collection too
  });
  startCollector({ ...p.deps, work: () => work, full: () => full });
  work += 50;
  full += 2;
  p.tick();
  p.idle();
  assert.equal(runs, 0, 'Hermes kendisi topladı');
  work += 50;
  full += 1;
  p.tick();
  p.idle();
  assert.equal(runs, 0);
  work += 50;
  p.tick();
  p.idle();
  assert.equal(runs, 1, "iş var, Hermes'in kendi tam toplaması yok");
  work += 50;
  p.tick();
  p.idle();
  assert.equal(runs, 2, "bizim toplamamız Hermes'inki sayılmaz");
  full += 1;
  p.go('background');
  assert.equal(runs, 3, 'arka plana geçişte yine toplanır');
  const q = phone(() => runs++);
  startCollector({
    ...q.deps,
    work: () => null,
    full: () => {
      throw new Error('stats');
    },
  });
  q.tick();
  assert.doesNotThrow(() => q.idle());
  assert.equal(runs, 4, 'sayılar bilinmeyen motorda her dakika toplanır');
});

/** The same phone with the allocator's free pages (purge) and a one-off timer (after); `log` keeps their order. */
function purgingPhone() {
  const log: string[] = [];
  const timers: { fn: () => void; ms: number }[] = [];
  const p = phone(() => void log.push('gc'));
  const deps: CollectorDeps = {
    ...p.deps,
    purge: () => void log.push('purge'),
    after: (fn, ms) => {
      const t = { fn, ms };
      timers.push(t);
      return () => {
        const i = timers.indexOf(t);
        if (i >= 0) timers.splice(i, 1);
      };
    },
  };
  return {
    ...p,
    deps,
    log,
    waits: () => timers.map((t) => t.ms),
    /** The timers run out (not the minute's tick). */
    later: () => timers.splice(0).forEach((t) => t.fn()),
  };
}

test('bellek: oda (ya da görüşme) bitince uygulama durulunca toplanır, sonra boş sayfalar telefona geri verilir', () => {
  const p = purgingPhone();
  const c = startCollector(p.deps);
  c.voiceEnded(() => false);
  assert.deepEqual(p.waits(), [SETTLE_MS]);
  assert.ok(SETTLE_MS >= 2_000 && SETTLE_MS <= 15_000, String(SETTLE_MS));
  assert.deepEqual(p.log, [], 'hemen değil: odanın ekranı ve ses bağlantısı önce kapanır');
  p.later();
  assert.deepEqual(p.log, [], 'süre dolunca da boş anı beklenir');
  p.idle();
  assert.deepEqual(p.log, ['gc', 'purge'], 'önce toplama (kopyalar serbest), sonra geri verme');
  p.later();
  p.idle();
  assert.deepEqual(p.log, ['gc', 'purge'], 'bir bitişe bir kez');
});

test('bellek: o arada başka oda açıldıysa (ses yine tutuluyor) geri verilmez; ikinci bitiş beklemeyi baştan başlatır', () => {
  const p = purgingPhone();
  const c = startCollector(p.deps);
  let held = false;
  c.voiceEnded(() => held);
  held = true;
  p.later();
  p.idle();
  assert.deepEqual(p.log, [], 'yeni oda açık: sayfalar ona lazım');
  held = false;
  c.voiceEnded(() => held);
  c.voiceEnded(() => held);
  assert.equal(p.waits().length, 1, 'aynı anda tek bekleme');
  p.later();
  p.idle();
  assert.deepEqual(p.log, ['gc', 'purge']);
  c.voiceEnded(() => {
    throw new Error('state');
  });
  p.later();
  assert.doesNotThrow(() => p.idle());
  assert.deepEqual(p.log, ['gc', 'purge', 'gc', 'purge'], 'bilinmeyen durumda geri verilir (oda açılırsa sayfaları yeniden alır)');
  c.voiceEnded(() => false);
  c.stop();
  p.later();
  p.idle();
  assert.equal(p.log.length, 4, 'durdurulunca bekleyen geri verme yapılmaz');
});

test('bellek: oda bittikten sonra bir hediye ya da efekt oynuyorsa toplama ve geri verme o bitene kadar bekler', () => {
  const p = purgingPhone();
  let playing = true;
  const c = startCollector({ ...p.deps, busy: () => playing });
  c.voiceEnded(() => false);
  p.later();
  p.idle();
  assert.deepEqual(p.log, [], 'efekt oynarken JS tutulmaz');
  assert.deepEqual(p.waits(), [BUSY_RETRY_MS], 'biraz sonra yeniden denenir');
  p.later();
  p.idle();
  assert.deepEqual(p.log, [], 'hâlâ oynuyor');
  playing = false;
  p.later();
  p.idle();
  assert.deepEqual(p.log, ['gc', 'purge'], 'efekt bitince toplanır ve geri verilir');
  assert.deepEqual(p.waits(), []);
  playing = true;
  c.voiceEnded(() => false);
  p.later();
  p.idle();
  c.stop();
  assert.deepEqual(p.waits(), [], 'durdurulunca efekt sonrası deneme de kalkar');
  const bad = purgingPhone();
  const d = startCollector({
    ...bad.deps,
    busy: () => {
      throw new Error('fx');
    },
  });
  d.voiceEnded(() => false);
  bad.later();
  assert.doesNotThrow(() => bad.idle());
  assert.deepEqual(bad.log, ['gc', 'purge'], 'efekt sorusu bozulursa bilinen yoldan: toplanır');
});

test('bellek: arka plana geçerken toplamadan sonra boş sayfalar da geri verilir; dakikalık toplamada verilmez', () => {
  const p = purgingPhone();
  startCollector(p.deps);
  p.tick();
  p.idle();
  assert.deepEqual(p.log, ['gc'], 'dakikalık toplama sayfaları tutar (oda onları yeniden kullanır)');
  p.go('background');
  assert.deepEqual(p.log, ['gc', 'gc', 'purge']);
  p.go('active');
  p.go('background');
  assert.deepEqual(p.log, ['gc', 'gc', 'purge', 'gc', 'purge']);
  const bad = purgingPhone();
  startCollector({
    ...bad.deps,
    purge: () => {
      throw new Error('purge');
    },
  }).voiceEnded(() => false);
  bad.later();
  assert.doesNotThrow(() => bad.idle());
  assert.doesNotThrow(() => bad.go('background'));
  assert.deepEqual(bad.log, ['gc', 'gc'], 'geri verme hatası toplamayı ve uygulamayı durdurmaz');
});

test('bellek: geri verme olmayan yerde (iOS, web, eski APK) oda bitince hiçbir şey yapılmaz; arka planda yalnız toplanır', () => {
  const p = purgingPhone();
  const c = startCollector({ ...p.deps, purge: null });
  c.voiceEnded(() => false);
  assert.deepEqual(p.waits(), []);
  p.go('background');
  assert.deepEqual(p.log, ['gc']);
  const web = purgingPhone();
  const w = startCollector({ ...web.deps, gc: null });
  w.voiceEnded(() => false);
  web.go('background');
  assert.deepEqual(web.waits(), []);
  assert.deepEqual(web.log, [], 'toplaması olmayan motorda geri verme de yok');
});

type FreePages = typeof import('../modules/similar-memory');
let loads = 0;
/** A new copy of modules/similar-memory: it looks its native module up once, when the app starts. */
const loadFreePages = (): Promise<FreePages> => import(`../modules/similar-memory/index.ts?load=${++loads}`);

test('bellek modülü: sonucu okunur, bozuk cevap "none", hata ve modülsüz APK null (iOS, web, eski APK)', async () => {
  const g = globalThis as { __nativeModules?: Record<string, unknown> };
  let answer: unknown = { how: 'all', ms: 12 };
  g.__nativeModules = { SimilarMemory: { purge: async () => answer } };
  const m = await loadFreePages();
  assert.equal(m.freePagesAvailable, true);
  assert.deepEqual(await m.giveBackFreePages(), { how: 'all', ms: 12 });
  answer = { how: 'purge' };
  assert.deepEqual(await m.giveBackFreePages(), { how: 'purge', ms: 0 });
  answer = 'tuhaf';
  assert.deepEqual(await m.giveBackFreePages(), { how: 'none', ms: 0 });
  answer = { how: 'her şey', ms: Number.NaN };
  assert.deepEqual(await m.giveBackFreePages(), { how: 'none', ms: 0 });
  g.__nativeModules = {
    SimilarMemory: {
      purge: async () => {
        throw new Error('native');
      },
    },
  };
  const failing = await loadFreePages();
  assert.equal(await failing.giveBackFreePages(), null);
  g.__nativeModules = {};
  const none = await loadFreePages();
  assert.equal(none.freePagesAvailable, false);
  assert.equal(await none.giveBackFreePages(), null);
});

test('bellek: yerel taraf sayfaları JS iş parçacığı dışında geri verir; yeni Android tamamını, eskisi bildiğini; 16 KB hizalı', () => {
  const dir = resolve(APP, 'modules/similar-memory/android/src/main');
  const kt = readFileSync(resolve(dir, 'java/expo/modules/similarmemory/SimilarMemoryModule.kt'), 'utf8');
  assert.match(kt, /AsyncFunction\("purge"\)/, 'JS iş parçacığını tutmaz');
  const c = readFileSync(resolve(dir, 'cpp/similar_memory_jni.c'), 'utf8');
  assert.match(c, /PURGE_ALL \(-104\)/);
  assert.match(c, /PURGE \(-101\)/);
  assert.ok(c.indexOf('opt(PURGE_ALL') < c.indexOf('opt(PURGE,'), 'önce M_PURGE_ALL, olmazsa M_PURGE');
  assert.match(c, /dlsym\(RTLD_DEFAULT, "mallopt"\)/, "mallopt'u olmayan eski Android'de bağlanmaz, çağrılmaz");
  assert.match(readFileSync(resolve(dir, 'cpp/CMakeLists.txt'), 'utf8'), /max-page-size=16384/, 'Play 16 KB sayfa ister');
  const config = JSON.parse(readFileSync(resolve(APP, 'modules/similar-memory/expo-module.config.json'), 'utf8'));
  assert.deepEqual(config.platforms, ['android']);
  const globals = readFileSync(resolve(APP, 'src/lib/webrtc-globals.ts'), 'utf8');
  assert.match(globals, /afterVoiceEnded\(\(\) => voiceAudio\.held\(\) > 0\)/, 'ses bırakılınca, yeni oda açılmadıysa');
  const gc = readFileSync(resolve(APP, 'src/lib/native-gc.ts'), 'utf8');
  assert.match(gc, /purge: freePagesAvailable \?/);
});

test('bellek: bir hediye ya da efekt oynarken toplama yapılmaz, bitince yapılır', () => {
  let runs = 0;
  let work = 0;
  const p = phone(() => {
    runs++;
    work++;
  });
  assert.equal(fxPlaying(), false);
  const { stop } = startCollector({ ...p.deps, work: () => work, busy: fxPlaying });
  work += MIN_WORK;
  const video = fxBegin();
  p.tick();
  p.idle();
  assert.equal(runs, 0, 'hediye videosu oynuyor');
  assert.deepEqual(p.laterMs(), [BUSY_RETRY_MS], 'biraz sonra yeniden denenir');
  assert.ok(BUSY_RETRY_MS >= 500 && BUSY_RETRY_MS <= 10_000, String(BUSY_RETRY_MS));
  const entry = fxBegin();
  video();
  video(); // ending twice doesn't end the entry effect playing with it
  assert.equal(fxPlaying(), true, 'giriş efekti hâlâ oynuyor');
  p.later();
  p.idle();
  assert.equal(runs, 0, 'giriş efekti bitmedi');
  p.tick();
  assert.equal(p.idlesWaiting(), 0, 'yeni dakika ikinci bir bekleyen kurmaz');
  entry();
  assert.equal(fxPlaying(), false);
  p.later();
  assert.equal(runs, 0, 'efekt bitince de JS boşta kalınca');
  p.idle();
  assert.equal(runs, 1, 'efekt bitince toplanır; o dakikanın işi unutulmaz');
  assert.deepEqual(p.laterMs(), []);
  // Ends with the stop: nothing waits behind it.
  const show = fxBegin();
  work += MIN_WORK;
  p.tick();
  p.idle();
  stop();
  assert.equal(p.started(), 0, 'durdurulunca bekleyen deneme de kalkar');
  show();
});

test('bellek: efekt oynarken arka plana geçişte yine toplanır; efekt sorusu bozulursa toplama bilinen yoldan yürür', () => {
  let runs = 0;
  const p = phone(() => runs++);
  startCollector({ ...p.deps, busy: () => true });
  p.tick();
  p.idle();
  assert.equal(runs, 0);
  p.go('background');
  assert.equal(runs, 1, 'arka planda ekranda bir şey görünmez');
  p.later();
  p.idle();
  assert.equal(runs, 1, 'arka planda bekleyen deneme toplamaz');
  p.go('active');
  p.tick();
  assert.equal(p.idlesWaiting(), 1, 'öne dönünce dakika yine kurulur');
  const q = phone(() => runs++);
  startCollector({
    ...q.deps,
    busy: () => {
      throw new Error('fx');
    },
  });
  q.tick();
  assert.doesNotThrow(() => q.idle());
  assert.equal(runs, 2);
  const noLater = phone(() => runs++);
  startCollector({ ...noLater.deps, after: undefined, busy: () => true });
  noLater.tick();
  noLater.idle();
  assert.equal(runs, 2, 'gecikme kurulamayan yerde bir sonraki dakikayı bekler');
  noLater.tick();
  assert.equal(noLater.idlesWaiting(), 1);
});

test('bellek: hediye ve efekt parçaları oynarken toplayıcıya bildirir', () => {
  const read = (path: string) => readFileSync(join(resolve(import.meta.dirname, '../src'), path), 'utf8');
  // Each piece that draws a gift or an effect over the room marks itself while it plays (lib/fx-busy).
  const pieces: [string, RegExp][] = [
    ['components/room/room-air.tsx', /useFxPlaying\(b\.length > 0 \|\| f\.length > 0\)/], // gifts flying to the seats
    ['components/room/room-air.tsx', /useFxPlaying\(!!cue\)/], // the stage: video, show, pop, full-screen Hareketli, rocket
    ['components/fx/video-fx.tsx', /useFxPlaying\(\)/], // gift and entry videos
    ['components/fx/entry.tsx', /useFxPlaying\(\)/], // entry banners
    ['components/fx/anim-layer.tsx', /useFxPlaying\(/], // seat Hareketli
  ];
  for (const [file, mark] of pieces) assert.match(read(file), mark, file);
  assert.match(read('lib/native-gc.ts'), /busy: fxPlaying/);
});
