// Büyük kameralı düzenler and Tam ekran (owners, 1 Jan 2027): fewer mics, bigger cameras. The other layouts keep their
// sizes; the chat always keeps its room.
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { ROOM_LAYOUTS, cameraCount, hdCamera } from '@/data/room-layouts';
import { CHAT_LEAST, STAGE_PAD, fitMics } from '@/lib/room-split';
import { FACE_STD, fitLayout, layoutPlan, videoTile, type Fitted } from '@/lib/seat-fit';
import { tileSeat } from '@/lib/stage-rows';

register('./mic-engine-hooks.mjs', import.meta.url);

const read = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
const get = (id: string) => ROOM_LAYOUTS.find((l) => l.id === id)!;
const BIG = ['video-1-full', 'video-3-big', 'video-4-big', 'video-3-tiles', 'video-4-tiles'];

/** The stage of `id` in a room whose stage, Balkon bar and chat share `box` px. */
function stage(id: string, width: number, box: number, boards = 0) {
  const s = get(id).layoutSchema;
  const plan = layoutPlan(s, width, false);
  const fit = fitMics<Fitted>((h, like) => fitLayout(s, plan, h, {}, like), null, box, 50, 280, boards);
  return { s, plan, fit };
}

describe('Büyük kameralı düzenler', () => {
  test('beş düzen: kamera, mikrofon ve oda seviyesi', () => {
    assert.deepEqual(
      BIG.map((id) => [get(id).name, cameraCount(get(id)), get(id).microphoneCapacity - cameraCount(get(id)), get(id).minimumRoomLevel]),
      [['Tam ekran', 1, 0, 4], ['Büyük kamera', 1, 2, 4], ['Büyük kamera', 2, 2, 5], ['Büyük kamera', 3, 0, 6], ['Büyük kamera', 4, 0, 7]],
    );
    assert.deepEqual(ROOM_LAYOUTS.filter((l) => l.layoutSchema.tile).map((l) => l.id).sort(), [...BIG].sort());
  });

  test('yer varken kare bugünkünden çok daha büyük, mikrofonlar aynı boyda', () => {
    const now = videoTile(layoutPlan(get('video-5').layoutSchema, 390, false), 1);
    const one = stage('video-3-big', 390, 700);
    const big = videoTile({ ...one.plan, tileH: one.fit.tile! }, 1);
    assert.ok(big.w * big.h >= 2 * now.w * now.h, `${big.w}x${big.h}`);
    assert.equal(one.fit.face, FACE_STD);
    const pair = videoTile(layoutPlan(get('video-6-duo').layoutSchema, 390, false), 2);
    const two = stage('video-4-big', 390, 700);
    assert.ok(two.fit.tile! >= 1.8 * pair.h, `${two.fit.tile}`);
  });

  test('her telefonda sohbete yer kalır: kare küçülür, sahne kaymaz; pano gelince de', () => {
    for (const id of BIG)
      for (const width of [320, 360, 390, 412, 480, 640])
        for (const box of [430, 480, 560, 640, 760, 900])
          for (const boards of [0, 50]) {
            const { fit } = stage(id, width, box, boards);
            const at = `${id} ${width} ${box} pano ${boards}: ${JSON.stringify(fit)}`;
            assert.ok(fit.height + boards <= box - 50 - STAGE_PAD - CHAT_LEAST, at);
            assert.ok(fit.tile! >= 96, at);
            const t = tileSeat(width / 2, fit.tile!);
            assert.ok(t.size >= 32, at);
          }
  });

  test('yer büyüdükçe kare küçülmez; pano, kareyi büyütmez', () => {
    for (const id of BIG) {
      let last = 0;
      for (let box = 430; box <= 1000; box += 7) {
        const t = stage(id, 390, box).fit.tile!;
        assert.ok(t >= last, `${id} ${box}: ${t} < ${last}`);
        assert.ok(stage(id, 390, box, 60).fit.tile! <= t, id);
        last = t;
      }
    }
  });

  test('öteki düzenlerin kare boyu değişmedi', () => {
    for (const l of ROOM_LAYOUTS.filter((x) => !x.layoutSchema.tile)) assert.equal(fitLayout(l.layoutSchema, layoutPlan(l.layoutSchema, 390, false), 500).tile, undefined, l.id);
    const plan = layoutPlan(get('video-5').layoutSchema, 390, false);
    assert.deepEqual([1, 2, 3, 4].map((n) => videoTile(plan, n)), [{ w: 263, h: 170 }, { w: 179, h: 129 }, { w: 116, h: 96 }, { w: 85, h: 96 }]);
  });
});

describe('Tam ekran', () => {
  test('görüntü odanın arkasında, hediyelerin ve koltuğun altında; dokunma almaz; karede ikinci kez çizilmez', () => {
    const room = read('components/room/live-room.tsx');
    const back = room.indexOf('<FullCamera');
    assert.ok(room.indexOf('<StageBackdrop') < back && back < room.indexOf('<StageFx stage={fxStage}'), 'arka planın üstünde, hediye videosunun altında');
    assert.match(read('components/room/full-camera.tsx'), /pointerEvents="none"/);
    assert.match(read('components/room/stage-layout.tsx'), /\{video && !full && <CallVideo/);
  });
});

describe('Büyük karede net görüntü', () => {
  test('yalnız tek büyük kameralı düzenler yüksek kalite ister', () => {
    assert.deepEqual(ROOM_LAYOUTS.filter(hdCamera).map((l) => l.id).sort(), ['video-1-full', 'video-3-big']);
    assert.equal(hdCamera(undefined), false);
  });

  test('kamera düzenin kalitesiyle açılır; açıkken düzen değişince yeni kaliteyle yeniden yayınlanır, kapalıyken hiç açılmaz', async () => {
    const timer = globalThis.setInterval;
    globalThis.setInterval = ((f: () => void, ms: number) => timer(f, ms).unref()) as typeof setInterval;
    const calls: string[] = [];
    let pub: { track: object; isMuted: boolean; trackSid: string } | undefined;
    const r = {
      state: 'Disconnected', remoteParticipants: new Map(), on: () => r,
      localParticipant: {
        permissions: { canPublish: true }, attributes: {}, getTrackPublication: () => pub, setAttributes: async () => {}, publishData: async () => {}, setMicrophoneEnabled: async () => {},
        unpublishTrack: async () => void (calls.push('kaldır'), (pub = undefined)),
        setCameraEnabled: async (on: boolean, o?: { resolution: { h: number } }) => {
          if (!on) return void (calls.push('kapat'), pub && (pub.isMuted = true));
          // As LiveKit does: a camera published before is only unmuted, at its old size.
          if (pub) return void (calls.push('sürdür'), (pub.isMuted = false));
          calls.push(`aç ${o!.resolution.h}`);
          pub = { track: {}, isMuted: false, trackSid: 'c' };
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
      engine.setCamera!(false, true);
      await settle();
      assert.deepEqual(calls, [], 'kapalı kamera düzen değişince açılmaz');
      engine.setCamera!(true, false);
      await settle();
      engine.setCamera!(false, false);
      await settle();
      engine.setCamera!(true, false);
      await settle();
      assert.deepEqual(calls.splice(0), ['aç 360', 'kapat', 'sürdür']);
      engine.setCamera!(true, true);
      await settle();
      assert.deepEqual(calls.splice(0), ['kaldır', 'aç 720']);
      engine.setCamera!(false, true);
      engine.setCamera!(false, false);
      await settle();
      assert.deepEqual(calls.splice(0), ['kapat']);
      engine.setCamera!(true, false);
      await settle();
      assert.deepEqual(calls.splice(0), ['kaldır', 'aç 360'], 'kapalıyken değişen kalite açılınca uygulanır');
      engine.disconnect();
      await settle();
    } finally {
      globalThis.setInterval = timer;
    }
  });
});
