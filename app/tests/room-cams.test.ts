// Kameralı düzenler with many cameras (owners, 30 Dec 2026: up to twelve): from the seventh live camera on, each phone
// takes the small picture of the others, and the full one again when fewer are left (lib/live/room-cams smallCams).
// The real voice engine in a fake room; the stand-ins are tests/mic-engine-hooks.mjs.
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';

register('./mic-engine-hooks.mjs', import.meta.url);

const LOW = 0;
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
    for (let n = 1; n <= 6; n++) join(n);
    changed();
    assert.ok(pubs.every((p) => p.videoQuality === HIGH), '6 kamera: tam görüntü');
    assert.equal(sets, 0, 'gereksiz istek gitmez');
    join(7);
    changed();
    assert.ok(pubs.every((p) => p.videoQuality === LOW), '7 kamera: küçük görüntü');
    changed();
    assert.equal(sets, 7, 'aynı durumda yeniden istenmez');
    pubs[0].isMuted = true;
    changed();
    assert.ok(pubs.every((p) => p.videoQuality === HIGH), 'biri kapatınca tam görüntü döner');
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
test('kamera koltuğunun tamamı kişinin kartını açar; düğmeler ve küçük koltuk onun üstünde', () => {
  const src = readFileSync(new URL('../src/components/room/stage-layout.tsx', import.meta.url), 'utf8');
  const tile = src.slice(src.indexOf('const videoTile'), src.indexOf('const mainSeat'));
  const at = (x: string) => {
    const i = tile.indexOf(x);
    assert.ok(i > 0, x);
    return i;
  };
  const press = at('onPress={() => onSeat(x.index)}');
  assert.ok(at('<CallVideo') < press, 'görüntünün üstünde');
  for (const over of ['renderSeat(x.index', 'onPress={onCamera}', 'onPress={onBeauty}']) assert.ok(press < at(over), over);
  const room = readFileSync(new URL('../src/components/room/live-room.tsx', import.meta.url), 'utf8');
  assert.match(room, /onSeat=\{pressSeat\}/, 'koltuğun kendi basışıyla aynı');
});
