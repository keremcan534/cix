/// <reference types="node" />
// Dans Pisti on the phone (lib/dance-core, docs/DANS_PISTI.md): what the server says is read without trusting its
// shape, the dancers' loop keeps to the song, the floor leaves the chat its room, and the app and the server agree on
// the levels, the loop and the tempos.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, test } from 'node:test';

import {
  BPM_MAX,
  BPM_MIN,
  DANCE_LEVELS,
  FLOOR_BAR,
  FLOOR_MAX,
  LOOP_BEATS,
  LOOP_BPM,
  LOOP_SECONDS,
  beatAt,
  clipLevel,
  danceGoal,
  danceProgress,
  danceUpLine,
  dropSoon,
  floorHeight,
  loopPos,
  loopSpeed,
  parseDance,
  parseDanceMenu,
  parseDanceNews,
  riseToShow,
  roundOff,
  type Dance,
} from '@/lib/dance-core';
import { CHAT_LEAST } from '@/lib/room-split';

import * as rules from '../../server/api/dance-rules.mjs';

const clip = (n: number) => `/api/fx/d/seviye-${n}.mp4?v=0123456789ab`;
const floor: Dance = { level: 2, coins: 4_500, from: 2_000, next: 10_000, dropsAt: 1_700_000_000_000, clip: clip(2), scene: '/api/fx/d/sahne-2.webp?v=abcdef012345' };

describe('Dans Pisti: sunucunun dediği', () => {
  test('pist okunur; pist yoksa ya da bozuksa oda eskisi gibi kalır', () => {
    assert.deepEqual(parseDance(floor), floor);
    assert.deepEqual(parseDance({ ...floor, level: 5, next: null, dropsAt: null }), { ...floor, level: 5, next: null, dropsAt: null });
    for (const raw of [undefined, null, 'x', 5, [], {}, { ...floor, level: 0 }, { ...floor, level: 6 }, { ...floor, level: 2.5 }, { ...floor, level: '2' }, { ...floor, coins: -1 }, { ...floor, coins: NaN }, { ...floor, coins: undefined }]) assert.equal(parseDance(raw), null, JSON.stringify(raw));
  });

  test('bozuk bir alan yalnız kendisi düşer: başka yerden video ya da resim açılmaz', () => {
    for (const bad of ['https://kotu.example/seviye-2.mp4?v=0123456789ab', '/api/fx/d/../x.mp4?v=0123456789ab', '/api/fx/d/seviye-6.mp4?v=0123456789ab', '/api/fx/d/seviye-2.mp4', '/api/fx/d/seviye-2.mp4?v=XYZ', 7, null]) assert.equal(parseDance({ ...floor, clip: bad })!.clip, null, String(bad));
    for (const bad of ['//kotu.example/sahne-1.webp?v=0123456789ab', '/api/fx/d/sahne-2.svg?v=0123456789ab', { uri: 'x' }]) assert.equal(parseDance({ ...floor, scene: bad })!.scene, null, String(bad));
    assert.equal(parseDance({ ...floor, scene: '/api/fx/d/sahne-1.jpg?v=0123456789ab' })!.scene, '/api/fx/d/sahne-1.jpg?v=0123456789ab');
    assert.equal(parseDance({ ...floor, next: 1_000 })!.next, null, 'başladığı yerden küçük hedef olmaz');
    assert.equal(parseDance({ ...floor, dropsAt: 'yarın' })!.dropsAt, null);
  });

  test('hediye paketi: seviye atladı mı', () => {
    assert.deepEqual(parseDanceNews({ ...floor, up: true }), { dance: floor, up: true });
    assert.equal(parseDanceNews({ ...floor, up: 1 })!.up, false);
    assert.equal(parseDanceNews(undefined), null);
  });

  test('hazır müzikler: bozuk parça atılır, hiç parça yoksa kapalı sayılır', () => {
    const t = { id: '12', title: 'Gece Işıkları', artist: 'Similar Club', seconds: 120, bpm: 128, beatMs: 40 };
    const menu = parseDanceMenu({
      on: true,
      tracks: [{ ...t, url: 'https://x/y.mp3' }, t, { ...t, id: '13; DROP' }, { ...t, id: '14', bpm: 60 }, { ...t, id: '15', title: ' ' }, { ...t, id: '16', seconds: 2 }, { ...t, id: '17', artist: 5, beatMs: -3 }, null, 'x'],
      levels: [{ level: 1, coins: 0 }, { level: 2, coins: 2_000 }, { level: 4, coins: 9 }, 'x'],
      dropMinutes: 10,
    });
    assert.deepEqual(menu, { on: true, tracks: [t, { ...t, id: '17', artist: '', beatMs: 0 }], levels: [{ level: 1, coins: 0 }, { level: 2, coins: 2_000 }], dropMinutes: 10 });
    assert.equal(parseDanceMenu({ on: true, tracks: [] }).on, false);
    assert.equal(parseDanceMenu({ on: 'evet', tracks: [t] }).on, false);
    for (const raw of [null, undefined, 'x', 3]) assert.deepEqual(parseDanceMenu(raw), { on: false, tracks: [], levels: [], dropMinutes: 10 });
  });
});

describe('Dans Pisti: ritim', () => {
  test('döngü şarkıyla döner: 16 vuruş, şarkının hızında', () => {
    assert.equal(LOOP_SECONDS, 8);
    assert.equal(loopSpeed(120), 1);
    assert.equal(loopSpeed(90), 0.75);
    // At its own tempo a second of song is a second of loop.
    assert.equal(loopPos(3, 120, 0), 3);
    assert.equal(loopPos(8, 120, 0), 0);
    assert.equal(loopPos(27.5, 120, 0), 3.5);
    // A faster song: 128 beats a minute, 16 of them in 7.5 s.
    assert.ok(Math.abs(loopPos(7.5, 128, 0)) < 1e-9);
    assert.ok(Math.abs(loopPos(1.875, 128, 0) - 2) < 1e-9);
    // The first beat is not at the song's start: before it the loop is in its last beats.
    assert.ok(Math.abs(loopPos(0.25, 120, 250)) < 1e-9);
    assert.ok(Math.abs(loopPos(0, 120, 500) - 7.5) < 1e-9);
    for (let s = -20; s < 500; s += 7.3) for (const bpm of [BPM_MIN, 113.7, BPM_MAX]) assert.ok(loopPos(s, bpm, 333) >= 0 && loopPos(s, bpm, 333) < LOOP_SECONDS + 1e-9);
  });

  test('her vuruş döngünün bir vuruşuna denk gelir', () => {
    for (const bpm of [100, 112, 120, 128, 140])
      for (let beat = 0; beat < 64; beat++) {
        const sec = 0.12 + (beat * 60) / bpm;
        assert.ok(Math.abs(beatAt(sec, bpm, 120) - beat) < 1e-6);
        const at = loopPos(sec + 1e-9, bpm, 120) / (60 / LOOP_BPM);
        assert.ok(Math.abs(at - (beat % LOOP_BEATS)) < 1e-6, `${bpm} ${beat}: ${at}`);
      }
  });

  test('dönen şarkıda sapma kısa yoldan ölçülür: başa dönüş atlama sayılmaz', () => {
    assert.ok(Math.abs(roundOff(119.9, 0.1, 120) - 0.2) < 1e-9);
    assert.equal(roundOff(10, 13, 120), 3);
    assert.equal(roundOff(10, 13, 0), 3, 'dönmeyen parça');
    assert.equal(roundOff(0, 100, 0), 100);
  });

  test('sunucuyla aynı sayılar', () => {
    assert.deepEqual([DANCE_LEVELS, LOOP_BEATS, LOOP_BPM, BPM_MIN, BPM_MAX], [rules.DANCE_LEVELS, rules.LOOP_BEATS, rules.LOOP_BPM, rules.BPM_MIN, rules.BPM_MAX]);
  });
});

describe('Dans Pisti: ekranda', () => {
  test('sohbete yer kalır: pist ancak artan yeri alır, yer azsa çubuğa iner, hiç yoksa çizilmez', () => {
    for (let area = 0; area < 900; area += 3)
      for (const small of [false, true]) {
        const h = floorHeight(area, small);
        assert.ok(h === 0 || h === FLOOR_BAR || (h > 100 && h <= FLOOR_MAX && !small), `${area}: ${h}`);
        if (h) assert.ok(area - h >= CHAT_LEAST, `${area}: sohbete ${area - h}`);
      }
    assert.equal(floorHeight(288, false), 158);
    assert.equal(floorHeight(600, false), FLOOR_MAX);
    assert.equal(floorHeight(600, true), FLOOR_BAR);
    assert.equal(floorHeight(120, false), 0);
  });

  test('çubuk: ne kadar doldu, kaç jeton kaldı, ne zaman iner', () => {
    assert.equal(danceProgress(floor), (4_500 - 2_000) / 8_000);
    assert.equal(danceProgress({ ...floor, next: null }), 1);
    assert.equal(danceProgress({ ...floor, coins: 99_999 }), 1);
    assert.equal(danceProgress({ ...floor, coins: 0 }), 0);
    assert.equal(danceGoal(floor), '4.500 / 10.000 jeton');
    assert.equal(danceGoal({ ...floor, coins: 1_250_000, next: null }), 'En üst seviye');
    const at = floor.dropsAt!;
    assert.equal(dropSoon(floor, at - 65_000), '1:05');
    assert.equal(dropSoon(floor, at - 4_100), '0:05');
    assert.equal(dropSoon(floor, at - 180_000), null);
    assert.equal(dropSoon(floor, at + 10), null);
    assert.equal(dropSoon({ ...floor, level: 1 }, at - 5_000), null, 'birinci seviye inmez');
    assert.equal(dropSoon({ ...floor, dropsAt: null }, at), null);
  });

  test('sohbet satırı: kim geldi; videosu henüz olmayan karakterin adı geçmez', () => {
    const at = (level: number, c = level): Dance => ({ ...floor, level, clip: clip(c) });
    assert.equal(danceUpLine('Mert', 2, at(3)), '🕺 Mert ananası getirdi! Pist 3. seviyede');
    assert.equal(danceUpLine('Mert', 1, at(4)), '🕺 Mert çileği, ananası ve küpü getirdi! Pist 4. seviyede');
    assert.equal(danceUpLine('Mert', 4, at(5)), '🕺 Mert ahtapotu ve kediyi getirdi! Pist 5. seviyede');
    assert.equal(danceUpLine('Mert', 1, at(2, 1)), '🕺 Mert pisti 2. seviyeye çıkardı!');
    assert.equal(danceUpLine('Mert', 1, { ...at(2), clip: null }), '🕺 Mert pisti 2. seviyeye çıkardı!');
    assert.deepEqual([clipLevel(clip(4)), clipLevel(null), clipLevel('x')], [4, 0, 0]);
  });
});

describe('Dans Pisti: seviye atlayışı ve ışıklar', () => {
  const src = (f: string) => readFileSync(resolve(import.meta.dirname, '../src/components/room', f), 'utf8');

  test('ışık patlaması ve "N. SEVİYE!" her atlayışta bir kez; video bitince ya da pist büyütülünce tekrar oynamaz', () => {
    // As the floor keeps it (dance-floor Floor): `n` counts the rises in sight; the lights burst for riseToShow(n, burst)
    // when they are up and say so (onBurst), the words play while riseToShow(n, said) and say so at their end (onEnd).
    let n = 0;
    let burst = 0;
    let said = 0;
    const bursts: number[] = [];
    const words: number[] = [];
    const lightsUp = () => {
      const b = riseToShow(n, burst);
      if (b) bursts.push((burst = b));
    };
    const wordsUp = () => {
      const w = riseToShow(n, said);
      if (w) words.push((said = w));
    };
    lightsUp();
    wordsUp();
    n = 1; // the level rises in sight
    lightsUp();
    wordsUp();
    lightsUp(); // a gift's or an entry's video ended, the floor grown back: the lights and the words come up again
    wordsUp();
    n = 2; // a rise while a video had the screen: once when the lights are back
    lightsUp();
    wordsUp();
    lightsUp();
    wordsUp();
    assert.deepEqual(bursts, [1, 2]);
    assert.deepEqual(words, [1, 2]);
    assert.equal(riseToShow(0, 0), 0);
  });

  test('pist bu sırayı izler: ışıklar patladığını, yazı bittiğini söyler', () => {
    const floor = src('dance-floor.tsx');
    assert.match(floor, /burst=\{riseToShow\(up\.n, burst\)\} onBurst=\{setBurst\}/);
    assert.match(floor, /riseToShow\(up\.n, said\) > 0 && !still && <LevelUp key=\{up\.n\} n=\{up\.n\}/);
    assert.match(floor, /onEnd=\{setSaid\}/);
    assert.match(floor, /run\.start\(\(\{ finished \}\) => \{\n\s+if \(finished\) onEnd\(n\);/);
    const lights = src('dance-lights.native.tsx');
    const effect = lights.slice(lights.indexOf('const bang = useSharedValue(0);'), lights.indexOf('const uniforms ='));
    assert.match(effect, /if \(!burst\) return;[\s\S]*withTiming\(0[\s\S]*onBurst\(burst\);[\s\S]*\}, \[burst, bang, onBurst\]\);/);
  });

  test('ışıklar odanın her çiziminde baştan kurulmaz: yalnız kendi değerleri değişince çizilir', () => {
    // Each draw of the lights made new path functions, so Reanimated stopped and started their four UI-thread mappers
    // again (useAnimatedReaction follows the function's captured values); the room draws on every gift and arrival.
    const lights = src('dance-lights.native.tsx');
    assert.match(lights, /export const DanceLights = memo\(function DanceLights\(/);
    const body = lights.slice(lights.indexOf('export const DanceLights'));
    assert.doesNotMatch(body, /CONFETTI\.filter/, 'konfeti grupları bir kez, dosyanın başında ayrılır');
    // What the floor hands the lights stays the same between the room's draws (numbers, the beat, two steady functions).
    const floor = src('dance-floor.tsx');
    assert.match(floor, /const onSlow = useCallback\(\(\) => setSlow\(true\), \[\]\);/);
    assert.match(floor, /<DanceLights w=\{Math\.round\(width\)\} h=\{h\} level=\{dance\.level\} beat=\{beat\} burst=\{riseToShow\(up\.n, burst\)\} onBurst=\{setBurst\} onSlow=\{onSlow\} \/>/);
  });
});
