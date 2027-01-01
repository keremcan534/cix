// Kameralı düzenler with many cameras (owners, 30 Dec 2026: up to twelve): from the seventh live camera on, each phone
// takes the small picture of the others, and the full one again when fewer are left (lib/live/room-cams smallCams).
// The real voice engine in a fake room; the stand-ins are tests/mic-engine-hooks.mjs.
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';

register('./mic-engine-hooks.mjs', import.meta.url);

const LOW = 0;
const MEDIUM = 1;
const HIGH = 2;
const settle = () => new Promise<void>((done) => setTimeout(done, 5));

test('7. kameradan sonra ötekilerin küçük görüntüsü alınır; azalınca tam görüntü döner', async () => {
  const timer = globalThis.setInterval;
  // The engine's own 2 s seat check would keep the test running.
  globalThis.setInterval = ((f: () => void, ms: number) => timer(f, ms).unref()) as typeof setInterval;
  let sets = 0;
  const camera = (sid: string) => {
    const pub = { trackSid: sid, track: {}, isMuted: false, isSubscribed: true, videoQuality: HIGH, setVideoQuality: (q: number) => void ((pub.videoQuality = q), sets++) };
    return pub;
  };
  const people = new Map<string, { identity: string; attributes: object; getTrackPublication: (s: string) => ReturnType<typeof camera> | undefined }>();
  const pubs: ReturnType<typeof camera>[] = [];
  const join = (n: number) => {
    const pub = camera(`c${n}`);
    pubs.push(pub);
    people.set(`u${n}`, { identity: `u${n}`, attributes: {}, getTrackPublication: (s) => (s === 'Camera' ? pub : undefined) });
  };
  const on = new Map<string, (() => void)[]>();
  const r = {
    state: 'Disconnected', remoteParticipants: people, on: (e: string, f: () => void) => (on.set(e, [...(on.get(e) ?? []), f]), r),
    localParticipant: { permissions: {}, attributes: {}, getTrackPublication: () => undefined, setAttributes: async () => {}, publishData: async () => {}, setMicrophoneEnabled: async () => {} },
    prepareConnection: async () => {}, startAudio: async () => {}, connect: async () => void (r.state = 'Connected'), disconnect: async () => void (r.state = 'Disconnected'),
  };
  (globalThis as unknown as { __newRoom: () => unknown }).__newRoom = () => r;
  try {
    const { createLiveKitEngine } = await import('@/lib/livekit-engine');
    const engine = createLiveKitEngine({ url: 'wss://x', getToken: async () => 't', attachAudio: false });
    engine.connect('1');
    await settle();
    const changed = () => on.get('TrackMuted')!.at(-1)!();
    for (let n = 1; n <= 3; n++) join(n);
    changed();
    assert.ok(pubs.every((p) => p.videoQuality === HIGH), '3 kamera: en net görüntü');
    assert.equal(sets, 0, 'gereksiz istek gitmez');
    for (let n = 4; n <= 6; n++) join(n);
    changed();
    assert.ok(pubs.every((p) => p.videoQuality === MEDIUM), '4–6 kamera: orta görüntü');
    sets = 0;
    join(7);
    changed();
    assert.ok(pubs.every((p) => p.videoQuality === LOW), '7 kamera: küçük görüntü');
    changed();
    assert.equal(sets, 7, 'aynı durumda yeniden istenmez');
    pubs[0].isMuted = true;
    changed();
    assert.ok(pubs.slice(1).every((p) => p.videoQuality === MEDIUM), 'biri kapatınca orta görüntü döner');
    pubs[0].isMuted = false;
    changed();
    const { focusCam } = await import('@/lib/live/room-cams');
    focusCam('u3');
    assert.deepEqual(pubs.map((p) => p.videoQuality), [LOW, LOW, HIGH, LOW, LOW, LOW, LOW], 'büyütülen net, ötekiler küçük; ortam değişmeden hemen');
    focusCam(null);
    assert.ok(pubs.every((p) => p.videoQuality === LOW), 'küçültünce eskisi gibi');
    engine.disconnect();
    await settle();
  } finally {
    globalThis.setInterval = timer;
  }
});

// Owners, 1 Jan 2027: the camera opened by itself on whoever came to a camera seat.
test('oda kamerasını yalnız kişinin kendi basışı açar', () => {
  const src = readFileSync(new URL('../src/components/room/live-room.tsx', import.meta.url), 'utf8');
  const turns = [...src.matchAll(/setCamOn\((.*)\);/g)].map((m) => m[1]).filter((x) => x !== 'false');
  assert.deepEqual(turns, ['!camOn'], 'yalnız toggleCam');
  assert.equal(src.match(/toggleCam\b/g)?.length, 3, 'tanımı, koltuk menüsü ve koltuktaki simge');
});

// Owners, 1 Jan 2027: only the small seat in the picture's corner opened the person's card, so a gift was hard to send.
test('kameranın her yeri kişinin kartını açar; düğmeler onun üstünde; küçük çerçeveli resim yok', () => {
  const tile = readFileSync(new URL('../src/components/room/cam-seat.tsx', import.meta.url), 'utf8');
  assert.match(tile, /<Pressable[^>]*style=\{StyleSheet\.absoluteFill\}[^>]*onPress=\{\(\) => onPress\(index\)\}/);
  assert.doesNotMatch(tile, /FramedAvatar/, 'çerçeveli resim yok');
  assert.match(tile, /\{!track && user && <Photo/, 'fotoğraf yalnız kamerası kapalı olanın küçük kutusunda');
  const stage = readFileSync(new URL('../src/components/room/camera-stage.tsx', import.meta.url), 'utf8');
  const press = stage.indexOf('renderSeat(t.index');
  for (const over of ['onPress={onCamera}', 'onPress={onBeauty}', 'onPress={() => onBig(']) assert.ok(press > 0 && press < stage.indexOf(over), over);
});
