/// <reference types="node" />
// "Oda sesi" off (lib/livekit-engine playPub): the voice server stops sending the voices to this phone, so nothing is
// heard even where the phone's own volume misses the voice (owners' video, Android 1.2.6, 19 Dec 2026).
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./mic-engine-hooks.mjs', import.meta.url);

const settle = () => new Promise<void>((done) => setTimeout(done, 5));
const voice = (withTrack = true) => {
  const track = { kind: 'Audio', isMuted: false, volume: 1, mediaStreamTrack: { enabled: true }, setVolume: (v: number) => void (track.volume = v) };
  const pub = {
    kind: 'Audio', track: withTrack ? track : undefined, isEnabled: true, told: [] as boolean[],
    setEnabled: (on: boolean) => void ((pub.isEnabled = on), pub.told.push(on)),
    emitTrackUpdate: () => void pub.told.push(pub.isEnabled),
  };
  return { track, pub };
};

async function enter(pubs: ReturnType<typeof voice>['pub'][], before = 1) {
  const on = new Map<string, ((...a: unknown[]) => void)[]>();
  const me = { permissions: {}, attributes: {}, getTrackPublication: () => undefined, setAttributes: async () => {}, publishData: async () => {}, setMicrophoneEnabled: async () => {} };
  const r = {
    state: 'Disconnected', localParticipant: me,
    remoteParticipants: new Map([['a', { identity: 'a', audioTrackPublications: new Map(pubs.map((p, i) => [String(i), p])), getTrackPublication: () => undefined }]]),
    on: (e: string, l: (...a: unknown[]) => void) => (on.set(e, [...(on.get(e) ?? []), l]), r),
    prepareConnection: async () => {}, startAudio: async () => {},
    connect: async () => void (r.state = 'Connected'), disconnect: async () => void (r.state = 'Disconnected'),
  };
  (globalThis as unknown as { __newRoom: () => unknown }).__newRoom = () => r;
  const { createLiveKitEngine } = await import('@/lib/livekit-engine');
  const engine = createLiveKitEngine({ url: 'wss://x', getToken: async () => 't', attachAudio: false });
  engine.setPlaybackVolume?.(before);
  engine.connect('1');
  await settle();
  return { engine, fire: (e: string, ...a: unknown[]) => on.get(e)?.forEach((l) => l(...a)) };
}

describe('oda sesi kapalı: ses sunucudan hiç gelmez', () => {
  const timer = globalThis.setInterval;
  // The engine's own 2 s seat check would keep the test running.
  before(() => void (globalThis.setInterval = ((f: () => void, ms: number) => timer(f, ms).unref()) as typeof setInterval));
  after(() => void (globalThis.setInterval = timer));

  test('kapatınca sunucuya söylenir, açınca geri istenir; telefonda ses nesnesi olmayan kişi de susar', async () => {
    const a = voice();
    const lost = voice(false);
    const p = await enter([a.pub, lost.pub]);
    p.engine.setPlaybackVolume?.(0);
    assert.deepEqual([a.pub.told, lost.pub.told], [[false], [false]]);
    assert.deepEqual([a.track.volume, a.track.mediaStreamTrack.enabled], [0, false]);
    p.engine.setPlaybackVolume?.(0.6);
    assert.deepEqual([a.pub.told, lost.pub.told], [[false, true], [false, true]]);
    assert.deepEqual([a.track.volume, a.track.mediaStreamTrack.enabled], [0.6, true]);
    p.engine.disconnect();
  });

  test('bağlanmadan önce kapatıldıysa odada zaten mikrofonda olanlar da susar', async () => {
    const lost = voice(false);
    const p = await enter([lost.pub], 0);
    assert.deepEqual(lost.pub.told, [false]);
    p.engine.disconnect();
  });

  test('kapalıyken mikrofona çıkan ve mikrofonunu açan da duyulmaz', async () => {
    const p = await enter([]);
    p.engine.setPlaybackVolume?.(0);
    const b = voice(false);
    p.fire('TrackPublished', b.pub);
    assert.deepEqual(b.pub.told, [false]);
    const c = voice();
    p.fire('TrackSubscribed', c.track, c.pub);
    assert.deepEqual([c.pub.isEnabled, c.track.volume, c.track.mediaStreamTrack.enabled], [false, 0, false]);
    // LiveKit switches the voice on by itself when its owner opens the mic.
    c.track.mediaStreamTrack.enabled = true;
    p.fire('TrackUnmuted', c.pub);
    assert.deepEqual([c.pub.isEnabled, c.track.mediaStreamTrack.enabled], [false, false]);
    p.engine.disconnect();
  });

  test('bağlantı yenilenince sunucuya yeniden söylenir; ses açıkken gereksiz istek gitmez', async () => {
    const a = voice();
    const p = await enter([a.pub]);
    p.fire('Reconnected');
    assert.deepEqual(a.pub.told, []);
    p.engine.setPlaybackVolume?.(0);
    p.fire('Reconnected');
    assert.deepEqual(a.pub.told, [false, false]);
    p.engine.disconnect();
  });
});
