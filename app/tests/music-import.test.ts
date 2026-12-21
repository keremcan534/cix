/// <reference types="node" />
// Kütüphanem'e toplu müzik ekleme (owners, 21 Dec 2026: the file picker made people walk folder by folder; Android now
// lists every song on the phone, ticked one by one or all at once). The pure part (lib/live/music-import): a library
// asset as a song (name split, length), A–Z order, the search, the server's limits, songs already in the library left
// out, the queue that goes on past a failed song, the report. Then the wiring: Android asks for audio only (no photo or
// video permission comes in), and the import touches nothing of how the room's music plays.
import { register } from 'node:module';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

register('./api-stub-hooks.mjs', import.meta.url);
process.env.EXPO_PUBLIC_API_URL = 'http://api.test';

const mod = () => import('@/lib/live/music-import');
const A = (id: string, filename: string, duration: number) => ({ id, filename, uri: `file:///storage/emulated/0/Music/${filename}`, duration });
const read = (p: string) => fs.readFileSync(path.resolve(import.meta.dirname, '..', p), 'utf8').replace(/\r\n/g, '\n');

describe('telefondaki şarkılar', () => {
  test('dosya adından sanatçı ve parça, süre yuvarlanır; bilinmeyen süre 0', async () => {
    const { songOf } = await mod();
    assert.deepEqual(songOf(A('1', 'Sezen Aksu - Gülümse.mp3', 245.6)), {
      id: '1',
      filename: 'Sezen Aksu - Gülümse.mp3',
      title: 'Gülümse',
      artist: 'Sezen Aksu',
      seconds: 246,
      uri: 'file:///storage/emulated/0/Music/Sezen Aksu - Gülümse.mp3',
    });
    const x = songOf(A('2', 'gece_mavisi.m4a', 0));
    assert.equal(x.title, 'gece mavisi');
    assert.equal(x.artist, '');
    assert.equal(x.seconds, 0);
    assert.equal(songOf(A('3', 'a.mp3', Number.NaN)).seconds, 0);
  });

  test('A–Z sıralı (Türkçe harfler yerinde), arama başlık, sanatçı ve dosya adında Türkçe harfleri katlayarak arar', async () => {
    const { songOf, sortSongs, filterSongs } = await mod();
    const list = sortSongs([A('1', 'Zeynep.mp3', 100), A('2', 'Şarkı.mp3', 100), A('3', 'Çiçek.mp3', 100), A('4', 'Barış Manço - Dönence.mp3', 300)].map(songOf));
    assert.deepEqual(list.map((s) => s.title), ['Çiçek', 'Dönence', 'Şarkı', 'Zeynep']);
    assert.deepEqual(filterSongs(list, 'baris').map((s) => s.id), ['4']);
    assert.deepEqual(filterSongs(list, 'ŞARKI').map((s) => s.id), ['2']);
    assert.deepEqual(filterSongs(list, 'manço dönence').map((s) => s.id), ['4']);
    assert.equal(filterSongs(list, '  ').length, 4);
    assert.equal(filterSongs(list, 'yok').length, 0);
  });

  test('sunucunun sınırları: tür, 5 saniye, 20 dakika (bilinmeyen süre yüklemede okunur)', async () => {
    const { songProblem } = await mod();
    assert.equal(songProblem({ filename: 'a.mp3', seconds: 200 }), null);
    assert.equal(songProblem({ filename: 'a.flac', seconds: 0 }), null);
    assert.equal(songProblem({ filename: 'a.opus', seconds: 200 }), 'Bu dosya türü çalınamıyor');
    assert.equal(songProblem({ filename: 'a.amr', seconds: 200 }), 'Bu dosya türü çalınamıyor');
    assert.equal(songProblem({ filename: 'a.mp3', seconds: 3 }), '5 saniyeden kısa');
    assert.equal(songProblem({ filename: 'a.mp3', seconds: 1200 }), null);
    assert.equal(songProblem({ filename: 'a.mp3', seconds: 1201 }), '20 dakikadan uzun');
  });

  test('kütüphanede olan şarkı: aynı ad ve sanatçı (harfler katlanır), süreler biliniyorsa 2 saniye içinde', async () => {
    const { inLibrary } = await mod();
    const lib = [{ title: 'Gülümse', artist: 'Sezen Aksu', seconds: 246 }];
    assert.equal(inLibrary({ title: 'GÜLÜMSE', artist: 'sezen  aksu', seconds: 247 }, lib), true);
    assert.equal(inLibrary({ title: 'Gülümse', artist: 'Sezen Aksu', seconds: 0 }, lib), true);
    assert.equal(inLibrary({ title: 'Gülümse', artist: 'Sezen Aksu' }, lib), true);
    assert.equal(inLibrary({ title: 'Gülümse', artist: 'Sezen Aksu', seconds: 300 }, lib), false);
    assert.equal(inLibrary({ title: 'Gülümse', artist: '', seconds: 246 }, lib), false);
    assert.equal(inLibrary({ title: 'Başka', artist: 'Sezen Aksu', seconds: 246 }, lib), false);
  });
});

describe('toplu ekleme', () => {
  test('sırayla kuyruk; kütüphanede olan, iki kez seçilen, sınır dışı ve yer kalmayanlar nedeniyle ayrılır', async () => {
    const { songOf, planImport } = await mod();
    const picked = [
      A('1', 'Sezen Aksu - Gülümse.mp3', 246),
      A('2', 'Tarkan - Kuzu Kuzu.mp3', 230),
      A('3', 'Ses kaydı.amr', 30),
      A('4', 'Tarkan - Kuzu Kuzu.mp3', 231),
      A('5', 'Uzun Mix.mp3', 3600),
      A('6', 'Ajda - Bir Anda.mp3', 200),
      A('7', 'MFÖ - Ele Güne Karşı.mp3', 210),
    ].map(songOf);
    const lib = [{ title: 'Gülümse', artist: 'Sezen Aksu', seconds: 246 }];
    const { queue, skipped } = planImport(picked, lib, 2);
    assert.deepEqual(queue.map((s) => s.id), ['2', '6']);
    assert.deepEqual(skipped, [
      { name: 'Sezen Aksu - Gülümse', reason: 'Zaten kütüphanende' },
      { name: 'Ses kaydı', reason: 'Bu dosya türü çalınamıyor' },
      { name: 'Tarkan - Kuzu Kuzu', reason: 'İki kez seçildi' },
      { name: 'Uzun Mix', reason: '20 dakikadan uzun' },
      { name: 'MFÖ - Ele Güne Karşı', reason: 'Kütüphanede yer kalmadı' },
    ]);
  });

  test('Dosyalardan seçilenler (süresi henüz bilinmeyen) adla ayıklanır', async () => {
    const { planImport } = await mod();
    const { trackName } = await import('@/lib/live/music');
    const files = ['Sezen Aksu - Gülümse.mp3', 'yeni.mp3'].map((n) => ({ ...trackName(n), filename: n }));
    const { queue, skipped } = planImport(files, [{ title: 'Gülümse', artist: 'Sezen Aksu', seconds: 246 }], 10);
    assert.deepEqual(queue.map((f) => f.filename), ['yeni.mp3']);
    assert.equal(skipped[0].reason, 'Zaten kütüphanende');
  });

  test('biri yüklenemese de kuyruk sürer; ilerleme her parçada söylenir; rapor kısaltılır', async () => {
    const { runImport, importReport } = await mod();
    const steps: string[] = [];
    const r = await runImport(
      ['a', 'b', 'c', 'd'],
      async (x) => {
        if (x === 'b') throw new Error('Parça yüklenemedi. İnternetini kontrol edip tekrar dene.');
        if (x === 'c') throw 'garip';
        return x.toUpperCase();
      },
      (x) => `şarkı ${x}`,
      (done, total) => steps.push(`${done}/${total}`),
    );
    assert.deepEqual(r.added, ['A', 'D']);
    assert.deepEqual(r.failed, [
      { name: 'şarkı b', reason: 'Parça yüklenemedi. İnternetini kontrol edip tekrar dene.' },
      { name: 'şarkı c', reason: 'Yüklenemedi' },
    ]);
    assert.deepEqual(steps, ['1/4', '2/4', '3/4', '4/4']);
    const many = Array.from({ length: 8 }, (_, i) => ({ name: `p${i}`, reason: 'Zaten kütüphanende' }));
    assert.equal(importReport(many), ['p0', 'p1', 'p2', 'p3', 'p4'].map((n) => `${n}: Zaten kütüphanende`).concat('+3 parça daha').join('\n'));
    assert.equal(importReport([]), '');
  });
});

describe('bağlantılar', () => {
  test('Android yalnızca müzik iznini ister: fotoğraf ve video izni gelmez', () => {
    const app = JSON.parse(read('app.json')) as { expo: { plugins: (string | [string, Record<string, unknown>])[] } };
    const ml = app.expo.plugins.find((p) => Array.isArray(p) && p[0] === 'expo-media-library') as [string, Record<string, unknown>];
    assert.ok(ml, 'expo-media-library app.json içinde ayarlı olmalı (yoksa varsayılanıyla fotoğraf/video izni ekler)');
    assert.deepEqual(ml[1].granularPermissions, ['audio']);
    assert.equal(ml[1].isAccessMediaLocationEnabled, false);
    const block = read('plugins/with-no-media-read.js');
    for (const p of ['READ_MEDIA_IMAGES', 'READ_MEDIA_VIDEO', 'READ_MEDIA_VISUAL_USER_SELECTED']) assert.ok(block.includes(`android.permission.${p}`), p);
    const native = read('src/lib/device-songs.native.ts');
    assert.match(native, /requestPermissionsAsync\(false, \['audio'\]\)/);
    assert.match(native, /getPermissionsAsync\(false, \['audio'\]\)/);
  });

  test('ekleme ekranı odanın sesine dokunmaz: oynatıcı, ses modu ya da oda sesi kodu yok', () => {
    for (const f of ['src/components/room/device-songs.tsx', 'src/lib/device-songs.native.ts', 'src/lib/live/music-import.ts']) {
      const src = read(f);
      for (const bad of ['expo-audio', 'audio-mode', 'createAudioPlayer', 'setAudioModeAsync', 'livekit', 'roomMusicAction', 'useRoomMusicPlayer']) assert.ok(!src.includes(bad), `${f}: ${bad}`);
    }
  });

  test('iPhone ve web dosya seçiciyi korur; Android listeyi açar, “Dosyalardan seç” yedekte kalır', () => {
    assert.match(read('src/lib/device-songs.native.ts'), /deviceSongsSupported = Platform\.OS === 'android'/);
    assert.match(read('src/lib/device-songs.ts'), /deviceSongsSupported = false/);
    const room = read('src/components/room/room-music.tsx');
    assert.match(room, /if \(deviceSongsSupported\) setDevice\(true\);\n\s*else void addFromPhone\(\);/);
    assert.match(room, /getDocumentAsync\(\{ type: \['audio\/\*'\], multiple: true, copyToCacheDirectory: false \}\)/);
    assert.match(read('src/components/room/device-songs.tsx'), /Dosyalardan seç/);
  });
});
