import assert from 'node:assert/strict';
import { test } from 'node:test';

import { COLLECT_EVERY_MS, MIN_WORK, startCollector, type CollectorDeps } from '@/lib/native-gc-core';

/** A phone in a test: its clock, its idle moments and its app state are turned by hand. */
function phone(gc: (() => void) | null) {
  const ticks: (() => void)[] = [];
  const idles: (() => void)[] = [];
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
    go: (next: string) => {
      state = next;
      listeners.forEach((f) => f(next));
    },
    started: () => ticks.length + listeners.length,
  };
}

test('bellek: uygulama öndeyken dakikada bir, JS boşta kalınca toplanır', () => {
  let runs = 0;
  const p = phone(() => runs++);
  const stop = startCollector(p.deps);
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
