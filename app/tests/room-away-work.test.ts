/// <reference types="node" />
// With a room open the app's timers go on in the background (modules/similar-room-service). What is only looked at, or can be
// handed over later, waits there: the seats' talking rings (lib/live/talkers) and the room's minutes (lib/room-minutes), each
// of which used to draw the app and write the whole saved state again every minute.
import { afterEach, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { resolve } from 'node:path';

import { newTalkers } from '@/lib/live/talkers';
import { nearEnd } from '@/lib/near-end';

register('./live-stub-hooks.mjs', { parentURL: import.meta.url, data: ['react-native'] });
register('./api-stub-hooks.mjs', import.meta.url);
const { AppState } = (await import('react-native')) as unknown as { AppState: { currentState: string; addEventListener: unknown } };
const { AWAY_MINUTES, countRoomMinutes } = await import('@/lib/room-minutes');

const listeners = new Set<(s: string) => void>();
AppState.addEventListener = (_: string, f: (s: string) => void) => (listeners.add(f), { remove: () => void listeners.delete(f) });
const go = (s: string) => {
  AppState.currentState = s;
  listeners.forEach((f) => f(s));
};
const MIN = 60_000;

describe('konuşma halkaları (lib/live/talkers)', () => {
  test('arka planda kimse uyandırılmaz; dönünce o an konuşanlar görünür', () => {
    let away = false;
    const apps = new Set<() => void>();
    const talkers = newTalkers(() => away, (l) => (apps.add(l), () => void apps.delete(l)));
    let drawn = 0;
    const stop = talkers.subscribe(() => void drawn++);
    talkers.set(new Set(['a']));
    assert.deepEqual([drawn, talkers.has('a')], [1, true]);
    away = true;
    for (let i = 0; i < 50; i++) talkers.set(new Set([`u${i % 3}`]));
    assert.equal(drawn, 1);
    away = false;
    apps.forEach((l) => l());
    assert.deepEqual([drawn, talkers.has('a'), talkers.has('u1')], [2, false, true]);
    stop();
    assert.equal(apps.size, 0, 'oda kapanınca dinleyen kalmaz');
  });
});

describe('odada geçen dakikalar (lib/room-minutes)', () => {
  let got: [number, number][] = [];
  const at = (iso: string) => mock.timers.enable({ apis: ['setInterval', 'Date'], now: Date.parse(iso) });
  beforeEach(() => {
    got = [];
    AppState.currentState = 'active';
  });
  afterEach(() => mock.timers.reset());
  const count = () => countRoomMinutes((n, today) => void got.push([n, today]));

  test('ekrandayken her dakika sayılır', () => {
    at('2026-12-30T12:00:00Z');
    const stop = count();
    mock.timers.tick(3 * MIN);
    assert.deepEqual(got, [[1, 1], [1, 1], [1, 1]]);
    stop();
    assert.equal(got.length, 3);
    assert.equal(listeners.size, 0);
  });

  test('arka planda biriktirilir, dönünce bir kerede verilir; hiçbir dakika kaybolmaz', () => {
    at('2026-12-30T12:00:00Z');
    const stop = count();
    go('background');
    mock.timers.tick(7 * MIN);
    assert.deepEqual(got, []);
    go('active');
    assert.deepEqual(got, [[7, 7]]);
    go('active');
    assert.equal(got.length, 1);
    stop();
  });

  test('uzun süre arka planda kalınca da arada verilir; odadan çıkınca kalan verilir', () => {
    at('2026-12-30T12:00:00Z');
    const stop = count();
    go('background');
    mock.timers.tick(60 * MIN);
    assert.equal(got.length, 60 / AWAY_MINUTES);
    mock.timers.tick(4 * MIN);
    stop();
    assert.equal(got.reduce((s, [n]) => s + n, 0), 64);
  });

  test("gece yarısını geçen dakikaların yalnız bugünkü kısmı bugünün görevine sayılır", () => {
    at('2026-12-30T20:55:00Z'); // 23:55 in Türkiye
    const stop = count();
    go('background');
    for (let i = 0; i < 11; i++) mock.timers.tick(MIN); // one by one: the clock stands at the end of each tick
    go('active');
    assert.deepEqual(got, [[11, 7]]); // the minute that ends at 00:00 is the new day's, as the counter itself is reset then
    stop();
  });
});

describe('görünmeyen işler', () => {
  const src = (f: string) => readFileSync(resolve(import.meta.dirname, '../src', f), 'utf8');

  test('uzun listenin altındaki yükleme işareti ancak sona yaklaşınca oynar', () => {
    const e = (y: number) => ({ contentOffset: { x: 0, y }, layoutMeasurement: { width: 400, height: 800 }, contentSize: { width: 400, height: 10_000 } });
    assert.deepEqual([nearEnd(e(0)), nearEnd(e(5_000)), nearEnd(e(8_900)), nearEnd(e(9_200))], [false, false, true, true]);
    assert.match(src('app/(tabs)/anlar.tsx'), /near\.set\(nearEnd\(e\.nativeEvent\)\)/);
  });

  test('yükleme işaretleri ve mağazanın ses dalgası örnekleri yalnız görünürken oynar', () => {
    assert.match(src('components/fx/brand-loader.tsx'), /if \(reduceMotion \|\| !inSight\) return;/);
    assert.match(src('components/fx/skeleton.tsx'), /useSweep\(useInSight\(\) && !reduceMotion\)/);
    assert.match(src('components/room/voice-wave.tsx'), /if \(still \|\| !inSight\) return;\n\s+const steps/);
  });

  test('ajans ve aile sohbeti yalnız öndeyken okur', () => {
    for (const f of ['components/agency-chat-live.tsx', 'components/family-chat-live.tsx']) {
      const s = src(f);
      const reads = [...s.matchAll(/everyWhileActive\(/g)].map((m) => m.index);
      assert.ok(reads.length > 0, f);
      for (const at of reads) {
        const from = Math.max(s.lastIndexOf('useFocusEffect(useCallback(', at), s.lastIndexOf('  useEffect(', at));
        assert.ok(s.startsWith('useFocusEffect', from), f);
      }
    }
  });

  test('Dans Pisti tam ekran oyunun altında bekler; odanın içindeki Ludo ve Fiske yanında oynamaya devam eder', () => {
    assert.match(src('components/room/live-room.tsx'), /const underWindow = useUnderWindow\(\);/);
    assert.match(src('components/room/live-room.tsx'), /const floorHold = [^;]*\bunderWindow\b/);
    assert.match(src('components/tables/screen.tsx'), /<MotionCover window=\{!panel\}>/);
  });

  test('görüşmenin saati yalnız kendi yazısını çizer, bütün ekranı değil', () => {
    const s = src('components/call-stage.tsx');
    const stage = s.slice(s.indexOf('export function CallStage'), s.indexOf('function Tool('));
    assert.doesNotMatch(stage, /useCallSeconds/);
    assert.match(s, /everyWhileShown\(\(\) => setTick/);
  });
});
