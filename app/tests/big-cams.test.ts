// Büyük kameralı düzenler and Tam ekran (owners, 1 Jan 2027): fewer mics, bigger cameras; the picture quality a room's
// cameras are sent in, and turning my camera around. The stage's sizes: tests/camera-stage.test.ts.
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { ROOM_LAYOUTS, cameraCount, cameraSize } from '@/data/room-layouts';

register('./mic-engine-hooks.mjs', import.meta.url);

type Shot = { facingMode: string; resolution: { h: number } };
const read = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
const get = (id: string) => ROOM_LAYOUTS.find((l) => l.id === id)!;
const BIG = ['video-1-full', 'video-3-big', 'video-4-big', 'video-3-tiles', 'video-4-tiles'];

describe('Büyük kameralı düzenler', () => {
  test('beş düzen: kamera, mikrofon ve oda seviyesi', () => {
    assert.deepEqual(
      BIG.map((id) => [get(id).name, cameraCount(get(id)), get(id).microphoneCapacity - cameraCount(get(id)), get(id).minimumRoomLevel]),
      [['Tam ekran', 1, 0, 4], ['Büyük kamera', 1, 2, 4], ['Büyük kamera', 2, 2, 5], ['Büyük kamera', 3, 0, 6], ['Büyük kamera', 4, 0, 7]],
    );
    assert.deepEqual(ROOM_LAYOUTS.filter((l) => l.layoutSchema.tile).map((l) => l.id), ['video-1-full']);
  });
});

describe('Tam ekran', () => {
  test('görüntü odanın arkasında, hediyelerin ve koltuğun altında; dokunma almaz; karede ikinci kez çizilmez', () => {
    const room = read('components/room/live-room.tsx');
    const back = room.indexOf('<FullCamera');
    assert.ok(room.indexOf('<StageBackdrop') < back && back < room.indexOf('<StageFx stage={fxStage}'), 'arka planın üstünde, hediye videosunun altında');
    assert.match(read('components/room/full-camera.tsx'), /pointerEvents="none"/);
    assert.match(read('components/room/camera-stage.tsx'), /behind: !!track && \(full \|\| enlarged\)/);
    assert.match(read('components/room/cam-seat.tsx'), /\{track && !behind && <CallVideo/);
  });
});

describe('Büyük karede net görüntü', () => {
  test('tek kamera 720, iki ile altı 540, yediden sonra 360 satır gönderir', () => {
    for (const l of ROOM_LAYOUTS) {
      const n = cameraCount(l);
      assert.equal(cameraSize(l), n === 1 ? 720 : n >= 2 && n <= 6 ? 540 : 360, l.id);
    }
    assert.equal(cameraSize(undefined), 360);
  });

  test('kamera düzenin kalitesiyle açılır; açıkken düzen değişince yeni kaliteyle yeniden yayınlanır, kapalıyken hiç açılmaz', async () => {
    const timer = globalThis.setInterval;
    globalThis.setInterval = ((f: () => void, ms: number) => timer(f, ms).unref()) as typeof setInterval;
    const calls: string[] = [];
    let pub: { track: { mediaStreamTrack: { stop: () => void }; restartTrack: (o: Shot) => Promise<void> }; isMuted: boolean; trackSid: string } | undefined;
    const r = {
      state: 'Disconnected', remoteParticipants: new Map(), on: () => r,
      localParticipant: {
        permissions: { canPublish: true }, attributes: {}, getTrackPublication: () => pub, setAttributes: async () => {}, publishData: async () => {}, setMicrophoneEnabled: async () => {},
        unpublishTrack: async () => void (calls.push('kaldır'), (pub = undefined)),
        setCameraEnabled: async (on: boolean, o?: Shot) => {
          if (!on) return void (calls.push('kapat'), pub && (pub.isMuted = true));
          // As LiveKit does: a camera published before is only unmuted, at its old size.
          if (pub) return void (calls.push('sürdür'), (pub.isMuted = false));
          calls.push(`aç ${o!.resolution.h}${o!.facingMode === 'user' ? '' : ' arka'}`);
          pub = { track: { mediaStreamTrack: { stop: () => void calls.push('durdur') }, restartTrack: async (x) => void calls.push(`çevir ${x.resolution.h} ${x.facingMode}`) }, isMuted: false, trackSid: 'c' };
        },
      },
      prepareConnection: async () => {}, startAudio: async () => {}, connect: async () => void (r.state = 'Connected'), disconnect: async () => void (r.state = 'Disconnected'),
    };
    (globalThis as unknown as { __newRoom: () => unknown }).__newRoom = () => r;
    const settle = () => new Promise<void>((done) => setTimeout(done, 5));
    try {
      const { createLiveKitEngine } = await import('@/lib/livekit-engine');
      const engine = createLiveKitEngine({ url: 'wss://x', getToken: async () => 't', attachAudio: false });
      engine.connect('1');
      await settle();
      engine.setCamera!(false, { size: 720, front: true });
      await settle();
      assert.deepEqual(calls, [], 'kapalı kamera düzen değişince açılmaz');
      engine.setCamera!(true, { size: 360, front: true });
      await settle();
      engine.setCamera!(false, { size: 360, front: true });
      await settle();
      engine.setCamera!(true, { size: 360, front: true });
      await settle();
      assert.deepEqual(calls.splice(0), ['aç 360', 'kapat', 'sürdür']);
      engine.setCamera!(true, { size: 720, front: true });
      await settle();
      assert.deepEqual(calls.splice(0), ['kaldır', 'aç 720']);
      engine.setCamera!(false, { size: 720, front: true });
      engine.setCamera!(false, { size: 360, front: true });
      await settle();
      assert.deepEqual(calls.splice(0), ['kapat']);
      engine.setCamera!(true, { size: 360, front: true });
      await settle();
      assert.deepEqual(calls.splice(0), ['kaldır', 'aç 360'], 'kapalıyken değişen kalite açılınca uygulanır');
      // "Kamerayı çevir": in place, so the others keep the same picture; never by publishing anew.
      engine.setCamera!(true, { size: 360, front: false });
      await settle();
      engine.setCamera!(true, { size: 360, front: true });
      engine.setCamera!(true, { size: 360, front: false });
      await settle();
      assert.deepEqual(calls.splice(0), ['çevir 360 environment', 'çevir 360 user', 'çevir 360 environment'], 'arka arkaya basınca son istenen kalır');
      engine.setCamera!(true, { size: 360, front: true });
      engine.setCamera!(false, { size: 360, front: true });
      await settle();
      assert.deepEqual(calls.splice(0), ['çevir 360 user', 'kapat', 'durdur'], 'çevrilirken kapatılan kamera açık kalmaz');
      engine.setCamera!(true, { size: 360, front: false });
      await settle();
      assert.deepEqual(calls.splice(0), ['kaldır', 'aç 360 arka'], 'kapalıyken değişen yön: önce yanlış kamera görünmez');
      engine.disconnect();
      await settle();
    } finally {
      globalThis.setInterval = timer;
    }
  });
});
