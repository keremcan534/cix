/// <reference types="node" />
// Android: another app takes my room camera (a WhatsApp video call) and lets it go again (owners, 1 Jan 2027): the picture
// goes off without an error, nobody leaves the room, and it opens by itself (lib/livekit-engine, RoomCamera.kt).
import { register } from 'node:module';
import { afterEach, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';

register('./mic-engine-hooks.mjs', import.meta.url);

const g = globalThis as unknown as { __newRoom: () => unknown; __appState?: (s: string) => void };
const calls: string[] = [];
const errors: string[] = [];
let free: (front: boolean, still: boolean) => void = () => {};
let pub: { track: { mediaStreamTrack: { stop(): void }; restartTrack(): Promise<void> }; isMuted: boolean; trackSid: string } | undefined;
let closed = 0;
const r = {
  state: 'Disconnected', remoteParticipants: new Map(), on: () => r,
  localParticipant: {
    permissions: { canPublish: true }, attributes: {}, getTrackPublication: () => pub, setAttributes: async () => {}, publishData: async () => {}, setMicrophoneEnabled: async () => {},
    unpublishTrack: async () => void (pub = undefined),
    setCameraEnabled: async (on: boolean) => {
      calls.push(on ? 'aç' : 'kapat');
      if (on) pub = { track: { mediaStreamTrack: { stop() {} }, restartTrack: async () => void calls.push('çevir') }, isMuted: false, trackSid: 'c' };
      else if (pub) pub.isMuted = true;
    },
  },
  prepareConnection: async () => {}, startAudio: async () => {}, connect: async () => void (r.state = 'Connected'), disconnect: async () => void ((r.state = 'Disconnected'), closed++),
};
g.__newRoom = () => r;
const { createLiveKitEngine } = await import('@/lib/livekit-engine');
const settle = async () => {
  for (let i = 0; i < 40; i++) await Promise.resolve();
};
const FRONT = { size: 360, front: true } as const;

describe('kamerayı başka uygulama alınca', () => {
  let engine: ReturnType<typeof createLiveKitEngine>;
  const later = (ms: number) => mock.timers.tick(ms);
  beforeEach(async () => {
    mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_000_000 });
    engine = createLiveKitEngine({ url: 'wss://x', getToken: async () => 't', attachAudio: false, onError: (m) => errors.push(m), onCameraFree: (l) => (free = l) });
    engine.connect('1');
    await settle();
    engine.setCamera!(true, FRONT);
    await settle();
    later(5_000);
    calls.length = errors.length = closed = 0;
  });
  afterEach(async () => {
    engine.disconnect();
    later(1_000);
    await settle();
    pub = undefined;
    mock.timers.reset();
  });

  test('görüntü bir kez kapanır; kamera boşalınca yeniden açılır; oda ve hata yok', async () => {
    free(true, false);
    await settle();
    free(true, false);
    await settle();
    assert.deepEqual(calls.splice(0), ['kapat'], 'donmuş son kare kalmaz');
    later(60_000);
    free(true, true);
    await settle();
    assert.deepEqual(calls, ['kapat', 'aç']);
    assert.equal(pub?.isMuted, false);
    assert.deepEqual([errors.length, closed], [0, 0]);
  });

  test('yeniden açılınca da başkası alırsa döngü sürer', async () => {
    free(true, false);
    await settle();
    free(true, true);
    await settle();
    later(5_000);
    calls.length = 0;
    free(true, false);
    await settle();
    assert.deepEqual(calls, ['kapat']);
  });

  test('kendi açıp kapatmamın ya da öbür kameranın haberi sayılmaz', async () => {
    free(false, false);
    free(false, true);
    engine.setCamera!(false, FRONT);
    engine.setCamera!(true, FRONT);
    await settle();
    calls.length = 0;
    free(true, false);
    await settle();
    assert.deepEqual(calls, []);
  });

  test('hiç yayına çıkamayan kamera (sunucu reddetti) durmadan açılıp kapanmaz', async () => {
    pub = undefined;
    for (let i = 0; i < 5; i++) {
      free(true, false);
      free(true, true);
      await settle();
      later(2_000);
    }
    assert.deepEqual(calls, []);
  });

  test('açık durmayan kamera birkaç kez denenir, sonra uygulamaya dönünce', async () => {
    for (let i = 0; i < 8; i++) {
      free(true, true);
      await settle();
      later(2_000);
    }
    assert.equal(calls.filter((c) => c === 'aç').length, 4);
    later(3_000);
    free(true, false);
    await settle();
    calls.length = 0;
    g.__appState!('active');
    await settle();
    assert.ok(calls.includes('aç'));
  });

  test('boş denince açılamayan kamera, telefon yine boş deyince bir daha denenir', async () => {
    free(true, false);
    await settle();
    free(true, true);
    await settle();
    later(20_000);
    calls.length = 0;
    free(true, true);
    await settle();
    assert.deepEqual(calls, ['kapat', 'aç']);
  });

  test('bu arada kapatılan kamera boşalınca açılmaz', async () => {
    free(true, false);
    await settle();
    engine.setCamera!(false, FRONT);
    await settle();
    calls.length = 0;
    free(true, true);
    await settle();
    assert.deepEqual(calls, []);
  });
});
