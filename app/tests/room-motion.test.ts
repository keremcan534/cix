/// <reference types="node" />
// What moves in a room and when it may: a Sahne dancer keeps its time (lib/live/beat danceTime) only while it can be
// seen (components/stage-dancer, lib/motion-scope), so a full-screen window over the room (a game table) or the room
// made small leaves no timers, redraws or loudness readers running; and "Animasyonları azalt" stills the room's
// Hareketli effects as it does the gifts (components/room/live-room, fx/anim-layer).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, test, mock } from 'node:test';

import { addBeatSource, danceTime, onBeat, reportLoudness, REST_BEAT_MS } from '@/lib/live/beat';

const src = (p: string) => readFileSync(resolve(import.meta.dirname, '../src', p), 'utf8');

/** The clock `ms` on, 10 ms at a time as a phone's timers fire (one long tick runs a timer set on the way at its end). */
const run = (ms: number, each?: (at: number) => void) => {
  for (let t = 10; t <= ms; t += 10) {
    mock.timers.tick(10);
    each?.(t);
  }
};

describe('Sahne dansçısının vakti', () => {
  // Stops and sources a test left, even when it failed: the beat's listeners live in the module.
  const left: (() => void)[] = [];
  afterEach(() => {
    left.splice(0).forEach((f) => f());
    mock.timers.reset();
  });

  test('müziksiz kendi vaktinde saniyede dört adım; durunca hiçbir saat ve dinleme kalmaz', () => {
    mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 50_000 });
    let listening = 0;
    left.push(addBeatSource(() => (listening++, () => void listening--)));
    let steps = 0;
    const stop = danceTime(() => steps++);
    left.push(stop);
    assert.equal(listening, 1, 'dans başlayınca odanın sesi dinlenir');
    assert.equal(steps, 1, 'ilk adım hemen');
    run(1_000);
    assert.equal(steps, 5, `vuruş ve arası, ${REST_BEAT_MS} ms'de bir vuruş`);
    stop();
    assert.equal(listening, 0, 'dansçı kalmayınca dinleme durur');
    run(10_000);
    assert.equal(steps, 5, 'durunca adım yok');
  });

  test('odanın vuruşunda: her vuruşta bir adım, iki vuruşun arasında bir adım', () => {
    mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 80_000 });
    const steps: number[] = [];
    left.push(danceTime(() => steps.push(Date.now())));
    const beats: number[] = [];
    left.push(onBeat(() => beats.push(Date.now())));
    // A drum every 600 ms (100 a minute) over a quiet floor, read every 40 ms.
    run(8_000, (t) => {
      if (t % 40 === 0) reportLoudness('mic', t % 600 < 80 ? 0.6 : 0.1);
    });
    const late = beats.filter((b) => b > 82_000);
    assert.ok(late.length >= 8, `vuruş bulundu: ${late.length}`);
    for (let i = 1; i < late.length; i++) {
      assert.ok(steps.includes(late[i]), `vuruşta adım: ${late[i]}`);
      const between = steps.filter((s) => s > late[i - 1] && s < late[i]);
      assert.equal(between.length, 1, `iki vuruş arasında tek adım: ${late[i - 1]}–${late[i]}`);
    }
  });

  test('bir öykü (düet) kendi adımında gider ve odayı dinletmez', () => {
    mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 90_000 });
    let listening = 0;
    left.push(addBeatSource(() => (listening++, () => void listening--)));
    let steps = 0;
    const stop = danceTime(() => steps++, 650);
    left.push(stop);
    assert.equal(listening, 0);
    run(1_950);
    assert.equal(steps, 3);
    stop();
    run(5_000);
    assert.equal(steps, 3);
  });

  test('dansçı yalnız görünürken vakit tutar; görünmezken saati, yeniden çizimi ve dinlemesi yok', () => {
    const dancer = src('components/stage-dancer.tsx');
    // Its only clock is danceTime, started while in sight (lib/motion-scope useInSight).
    assert.match(dancer, /import \{ useInSight \} from '@\/lib\/motion-scope';/);
    assert.match(dancer, /useEffect\(\(\) => \(on \? danceTime\(/);
    assert.match(dancer, /const inSight = useInSight\(\);\n\s*useSteps\([\s\S]*?\}, inSight, story\?\.ms\);/);
    for (const own of [/setTimeout\(/, /setInterval\(/, /onBeat\(/]) assert.doesNotMatch(dancer, own, `kendi saati yok: ${own}`);
    // Its bounce is built once: a new interpolation on each step builds the view's native animation nodes again.
    assert.match(dancer, /const bounce = useMemo\(/);
    assert.match(dancer, /transform: bounce,/);
    assert.equal(dancer.match(/hop\.interpolate\(/g)?.length, 3);
  });
});

describe('Animasyonları azalt: odadaki Hareketli', () => {
  test('küçük efektler uçmaz, tam ekranlar sahneye girmez (mikrofondaki resim durağan kalır)', () => {
    const room = src('components/room/live-room.tsx');
    assert.match(room, /<AnimLayer[^>]*?off=\{settings\.effectsOff \|\| settings\.reduceMotion\}/);
    assert.match(room, /const playAnimFx = \([^)]*\) => \{\n\s*if \(!visibleRef\.current \|\| settings\.effectsOff \|\| settings\.reduceMotion\) return;\n/);
    // The picture on the sender's mic doesn't hang on the layer: it shows, still, with reduced motion.
    assert.match(room, /subscribeRoom\(id, \(e\) => \{[\s\S]*?react\(e\.fromUserId, a\.name, \{ art: a\.preview_asset/);
  });
});
