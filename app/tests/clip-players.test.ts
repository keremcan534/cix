/// <reference types="node" />
// Each player of expo-audio is a media player of the phone that loads its file at once and wakes the app twice a second until
// it is let go, playing or not (BaseAudioPlayer.startUpdating). So: none before the first tap on a clip, few kept after it, and
// a finished game leaves none (lib/clip-core, lib/table-sound).
import { afterEach, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { resolve } from 'node:path';

import { newClip, type ClipStatus } from '@/lib/clip-core';

register('./clip-hooks.mjs', import.meta.url);

const STILL: ClipStatus = { playing: false, duration: 0, currentTime: 0, isLoaded: false, isBuffering: true, didJustFinish: false };
let open = 0;
function device() {
  open++;
  const ls = new Set<(s: ClipStatus) => void>();
  return {
    currentStatus: STILL,
    addListener: (_: 'playbackStatusUpdate', l: (s: ClipStatus) => void) => (ls.add(l), { remove: () => void ls.delete(l) }),
    say: (s: Partial<ClipStatus>) => ls.forEach((l) => l({ ...STILL, isLoaded: true, isBuffering: false, duration: 7, ...s })),
  };
}
const clip = () => newClip(device, () => void open--);

describe('sesli mesajın oynatıcısı (lib/clip-core)', () => {
  beforeEach(() => void (open = 0));

  test('ekrandaki otuz sesli mesaj hiç oynatıcı açmaz; dokunulan bir tane açar', () => {
    const list = Array.from({ length: 30 }, clip);
    assert.equal(open, 0);
    assert.equal(list[3].open(), list[3].open());
    assert.equal(open, 1);
    list.forEach((c) => c.close());
    assert.equal(open, 0);
  });

  test('sonuna kadar dinlenenlerden yalnız sonuncusu açık kalır; kapananın süresi ekranda durur', () => {
    const list = Array.from({ length: 5 }, clip);
    for (const c of list) {
      const d = c.open();
      d.say({ playing: true });
      d.say({ didJustFinish: true, currentTime: 7 });
      d.say({ currentTime: 0 });
    }
    assert.equal(open, 1);
    assert.equal(list[4].now() !== null, true);
    assert.deepEqual([list[0].status().duration, list[0].status().currentTime, list[0].status().playing], [7, 0, false]);
    list[4].close();
  });

  test('yeniden dinlenen klip, bir başkası bitince kesilmez; yarıda durdurulan da yerini kaybetmez', () => {
    const [a, b, c] = [clip(), clip(), clip()];
    const [da, db, dc] = [a.open(), b.open(), c.open()];
    dc.say({ currentTime: 3 }); // paused half way
    da.say({ didJustFinish: true });
    da.say({ playing: true, currentTime: 1 });
    db.say({ didJustFinish: true });
    assert.deepEqual([a.now() !== null, b.now() !== null, c.status().currentTime], [true, true, 3]);
    [a, b, c].forEach((x) => x.close());
    assert.equal(open, 0);
  });

  test('ekranı her değişiklikte uyarır, kapandıktan sonra eski oynatıcı bir şey söyleyemez', () => {
    const c = clip();
    let told = 0;
    const stop = c.subscribe(() => void told++);
    const d = c.open();
    d.say({ playing: true });
    c.close();
    const at = told;
    d.say({ playing: true });
    assert.deepEqual([told, c.status().playing], [at, false]);
    stop();
  });

  test('sesli mesaj ve ses tanıtımı ekranları oynatıcıyı kendileri açmaz', () => {
    for (const f of ['components/dm-voice.tsx', 'components/family-chat-live.tsx', 'components/voice-intro.tsx']) {
      assert.doesNotMatch(readFileSync(resolve(import.meta.dirname, '../src', f), 'utf8'), /useAudioPlayer\b/, f);
    }
  });
});

describe('oyun sesleri (lib/table-sound)', () => {
  type Made = { every: number; gone: boolean };
  const made: Made[] = [];
  const g = globalThis as unknown as { __newPlayer: unknown; require: unknown };
  g.require = () => 1;
  g.__newPlayer = (_: unknown, o?: { updateInterval?: number }) => {
    const p = { every: o?.updateInterval ?? 500, gone: false, volume: 1, seekTo: async () => {}, play() {}, pause() {}, remove: () => void (p.gone = true), release() {} };
    made.push(p);
    return p;
  };
  const alive = () => made.filter((p) => !p.gone).length;
  beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
  afterEach(() => mock.timers.reset());

  test('oyuncuların durumu sorulmaz; masa sessiz kalınca hepsi bırakılır, sonraki seste yeniden açılır', async () => {
    const { TABLE_QUIET_MS, playTable } = await import('@/lib/table-sound');
    for (let i = 0; i < 12; i++) for (const s of ['clack', 'edge', 'pocket', 'tile'] as const) playTable(s);
    assert.equal(alive(), 5 + 3 + 3 + 2);
    assert.equal(made.every((p) => p.every >= 60_000), true, 'saniyede iki kez uyandırmaz');
    mock.timers.tick(TABLE_QUIET_MS - 1);
    assert.equal(alive(), 13);
    playTable('tile');
    mock.timers.tick(TABLE_QUIET_MS - 1);
    assert.equal(alive(), 13, 'oyun sürerken bırakılmaz');
    mock.timers.tick(1);
    assert.equal(alive(), 0);
    playTable('tile');
    assert.equal(alive(), 1);
    mock.timers.tick(TABLE_QUIET_MS);
  });
});
