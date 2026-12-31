/// <reference types="node" />
// The picture of a video call (docs/ARAMA_KALITESI.md; owners, 1 Jan 2027: "720p standart olsun, kişi 1080p seçebilsin,
// kendi tercihi olsun"): what the camera opens at and sends, what a choice changes in a running call, and the reading.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { resolve } from 'node:path';
import { after, beforeEach, describe, test } from 'node:test';

import { CAMERA, cameraGaveHd, parseQuality, qualityNow, readGot, readSent } from '@/lib/call-quality-core';

process.env.EXPO_PUBLIC_LIVEKIT_URL = 'wss://test';
register('./call-camera-hooks.mjs', import.meta.url);
const media = await import('@/lib/call-media');
const quality = await import('@/lib/call-quality');

const src = (p: string) => readFileSync(resolve(import.meta.dirname, '../src', p), 'utf8');
const settle = () => new Promise((done) => setTimeout(done, 5));

describe('Seçim', () => {
  test('seçmeyen, bozuk ya da eski kayıt: 720p', () => {
    for (const raw of [null, '', '{}', 'HD', '1080', 'std']) assert.equal(parseQuality(raw), 'std', String(raw));
    assert.equal(parseQuality('hd'), 'hd');
  });
  test('düşük veri modu açıkken 1080p seçilmiş olsa da 720p gider', () => {
    assert.equal(qualityNow('hd', false), 'hd');
    assert.equal(qualityNow('hd', true), 'std');
    assert.equal(qualityNow('std', false), 'std');
  });
});

describe('Gönderilen görüntü', () => {
  test('standart 1280×720, 30 kare, en çok 2,5 Mbps; zayıf internette bugünkü 360p ve 180p', () => {
    const c = CAMERA.std;
    assert.deepEqual([c.width, c.height, c.fps, c.kbps], [1280, 720, 30, 2500]);
    assert.deepEqual(c.layers.map((l) => [l.width, l.height, l.kbps, l.fps]), [[320, 180, 160, 20], [640, 360, 450, 20]]);
  });
  test('1080p seçeneği 1920×1080, en çok 4 Mbps; zayıf internette önce 540p’ye iner', () => {
    const c = CAMERA.hd;
    assert.deepEqual([c.width, c.height, c.fps, c.kbps], [1920, 1080, 30, 4000]);
    assert.deepEqual(c.layers.map((l) => [l.width, l.height, l.kbps, l.fps]), [[320, 180, 160, 20], [960, 540, 900, 25]]);
  });
  test('kameranın verdiği boy 1080p mi: dik ya da yatay', () => {
    assert.equal(cameraGaveHd({ width: 1920, height: 1080 }), true);
    assert.equal(cameraGaveHd({ width: 1080, height: 1920 }), true);
    assert.equal(cameraGaveHd({ width: 1280, height: 720 }), false);
    // A phone that doesn't say is believed: the reading shows what really goes.
    assert.equal(cameraGaveHd({}), true);
  });
});

const out = (rid: string, h: number, fps: number, bytes: number, at: number, more = {}) => ({ type: 'outbound-rtp', id: rid, rid, frameWidth: (h * 16) / 9, frameHeight: h, framesPerSecond: fps, bytesSent: bytes, timestamp: at, qualityLimitationReason: 'none', ...more });

describe('Ölçüm', () => {
  test('giden: akan en büyük katman, hepsinin toplam hızı', () => {
    const first = readSent([out('q', 180, 20, 0, 1000), out('h', 360, 20, 0, 1000), out('f', 720, 30, 0, 1000)], null);
    assert.equal(first.reading.kbps, null, 'tek okumadan hız çıkmaz');
    const r = readSent([out('q', 180, 20, 40_000, 3000), out('h', 360, 20, 110_000, 3000), out('f', 720, 30, 600_000, 3000)], first.mark).reading;
    assert.deepEqual([r.p, r.fps, r.kbps, r.limit], [720, 30, 3000, null]);
  });
  test('durmuş üst katman sayılmaz; sınırlayan internet mi telefon mu', () => {
    const net = { qualityLimitationReason: 'bandwidth' };
    const r = readSent([out('q', 180, 20, 0, 1, net), out('h', 360, 20, 0, 1, net), out('f', 720, 0, 0, 1, net)], null).reading;
    assert.deepEqual([r.p, r.limit], [360, 'net']);
    assert.equal(readSent([out('f', 720, 17, 0, 1, { qualityLimitationReason: 'cpu' })], null).reading.limit, 'phone');
  });
  test('kamera yeniden açılınca sayaç sıfırdan başlar: eksi hız gösterilmez', () => {
    const was = readSent([out('f', 720, 30, 900_000, 1000)], null).mark;
    assert.equal(readSent([out('f', 1080, 30, 10_000, 3000)], was).reading.kbps, null);
  });
  test('gelen: boy, kare, hız; dik görüntü de aynı adla', () => {
    const at = (bytes: number, t: number) => [{ type: 'inbound-rtp', id: 'v', frameWidth: 1080, frameHeight: 1920, framesPerSecond: 29.6, bytesReceived: bytes, timestamp: t }];
    const r = readGot(at(1_000_000, 3000), readGot(at(0, 1000), null).mark).reading;
    assert.deepEqual([r.p, r.fps, r.kbps], [1080, 30, 4000]);
  });
  test('kodek ve kodlayıcı okunur; eksik ya da boş istatistik çökertmez', () => {
    const r = readSent([{ type: 'codec', id: 'c', mimeType: 'video/VP8' }, out('f', 720, 30, 0, 1, { codecId: 'c', encoderImplementation: 'libvpx' })], null).reading;
    assert.equal(r.tech, 'VP8 · libvpx');
    for (const read of [readSent, readGot]) assert.deepEqual(read([], null).reading, { p: null, fps: null, kbps: null, limit: null, tech: '' });
  });
});

type Enc = { rid: string; active: boolean; scaleResolutionDownBy?: number; maxBitrate?: number; maxFramerate?: number };
type Call = { do: string; capture?: { facingMode?: string; resolution?: { width: number; height: number } }; publish?: { videoEncoding: { maxBitrate: number }; videoSimulcastLayers: { height: number }[] } };
/** A room whose camera opens at once at `gives`, or at what was asked for; the `failsAt`th opening or turn is refused. */
function fakeRoom(gives?: { width: number; height: number }, failsAt = 0) {
  const calls: Call[] = [];
  const starts = () => calls.filter((c) => c.do === 'open' || c.do === 'turn').length;
  // The small layers are off, as they are while the other side watches the big one.
  const sender: { encodings: Enc[] } = { encodings: [{ rid: 'q', active: false }, { rid: 'h', active: false }, { rid: 'f', active: true }] };
  const media = { size: {} as object, live: false };
  const track = {
    publishOptions: {} as Call['publish'],
    mediaStreamTrack: { getSettings: () => media.size, stop: () => void (media.live = false) },
    sender: { getParameters: () => structuredClone(sender), setParameters: async (p: typeof sender) => void Object.assign(sender, p) },
    restartTrack: async (capture: Call['capture']) => {
      calls.push({ do: 'turn', capture, publish: track.publishOptions });
      await settle();
      if (starts() === failsAt) throw new Error('camera');
      Object.assign(media, { size: gives ?? capture?.resolution ?? {}, live: true });
    },
  };
  let pub: { isMuted: boolean; track: typeof track; options?: Call['publish'] } | undefined;
  const localParticipant = {
    getTrackPublication: () => pub,
    setMicrophoneEnabled: async () => {},
    setCameraEnabled: async (on: boolean, capture?: Call['capture'], publish?: Call['publish']) => {
      calls.push({ do: on ? 'open' : 'close', capture, publish });
      if (!on) return void (pub && ((pub.isMuted = true), (media.live = false)));
      await settle();
      if (starts() === failsAt) throw new Error('camera');
      Object.assign(media, { size: gives ?? capture?.resolution ?? {}, live: true });
      if (pub) return void (pub.isMuted = false);
      track.publishOptions = publish;
      pub = { isMuted: false, track, options: publish };
    },
    unpublishTrack: async () => {
      calls.push({ do: 'drop' });
      pub = undefined;
    },
  };
  const r = { state: 'Connected', localParticipant, remoteParticipants: new Map(), on: () => r, connect: async () => {}, startAudio: async () => {}, disconnect: async () => {} };
  (globalThis as Record<string, unknown>).__callRoom = () => r;
  return Object.assign(calls, { sender, media, pub: () => pub });
}
const names = (calls: Call[]) => calls.map((c) => c.do);
const join = async (video = true) => {
  await media.joinCallMedia(1, 'token', video, 'peer');
  await settle();
};
const wait = () => new Promise((done) => setTimeout(done, 40));

describe('Aramanın kamerası', () => {
  // The call watches where its sound comes out until it is left.
  after(() => media.leaveCallMedia());
  beforeEach(() => {
    media.leaveCallMedia();
    quality.limitCallQuality(false);
    quality.chooseCallQuality('std');
  });

  test('standart 720p ve 2,5 Mbps ile açılır', async () => {
    const calls = fakeRoom();
    await join();
    assert.deepEqual(names(calls), ['open']);
    assert.equal(calls[0].capture?.resolution?.height, 720);
    assert.equal(calls[0].publish?.videoEncoding.maxBitrate, 2_500_000);
    assert.deepEqual(calls[0].publish?.videoSimulcastLayers.map((l) => l.height), [180, 360]);
  });
  test('1080p seçen 1080p gönderir; kamerayı çevirince de', async () => {
    quality.chooseCallQuality('hd');
    const calls = fakeRoom();
    await join();
    assert.equal(calls[0].capture?.resolution?.height, 1080);
    assert.equal(calls[0].publish?.videoEncoding.maxBitrate, 4_000_000);
    media.flipCallCamera();
    await wait();
    assert.deepEqual(names(calls), ['open', 'turn']);
    assert.deepEqual([calls[1].capture?.facingMode, calls[1].capture?.resolution?.height], ['environment', 1080]);
  });
  test('arama sürerken seçince kamera yerinde yeni boyla başlar; görüntü odadan çıkmaz', async () => {
    const calls = fakeRoom();
    await join();
    quality.chooseCallQuality('hd');
    await wait();
    // Taken out and put back, the other side stayed black (seen with two browsers, 1 Jan 2027).
    assert.deepEqual(names(calls), ['open', 'turn']);
    assert.equal(calls[1].capture?.resolution?.height, 1080);
    assert.equal(calls.pub()?.options?.videoEncoding.maxBitrate, 4_000_000, 'bağlantı kopup yeniden kurulunca da aynı kalite');
  });
  test('katmanların hepsi yeni ayarı alır, o an kapalı olanlar da; açık olan değişmez', async () => {
    const calls = fakeRoom();
    await join();
    quality.chooseCallQuality('hd');
    await wait();
    const row = () => calls.sender.encodings.map((e) => [e.rid, e.active, e.scaleResolutionDownBy, e.maxBitrate, e.maxFramerate]);
    assert.deepEqual(row(), [['q', false, 6, 160_000, 20], ['h', false, 2, 900_000, 25], ['f', true, 1, 4_000_000, 30]]);
    quality.chooseCallQuality('std');
    await wait();
    assert.deepEqual(row(), [['q', false, 4, 160_000, 20], ['h', false, 2, 450_000, 20], ['f', true, 1, 2_500_000, 30]]);
  });
  test('aynısını yeniden seçmek görüntüyü kesmez', async () => {
    const calls = fakeRoom();
    await join();
    quality.chooseCallQuality('std');
    await wait();
    assert.deepEqual(names(calls), ['open']);
  });
  test('kapalı kamera seçimle açılmaz; kişi açınca yeni kaliteyle açılır', async () => {
    const calls = fakeRoom();
    await join();
    media.setCallCamera(false);
    await wait();
    quality.chooseCallQuality('hd');
    await wait();
    assert.deepEqual(names(calls), ['open', 'close', 'drop']);
    media.setCallCamera(true);
    await wait();
    assert.equal(calls.at(-1)?.do, 'open');
    assert.equal(calls.at(-1)?.capture?.resolution?.height, 1080);
  });
  test('görüntü yeniden açılırken kapatılan kamera kapalı kalır', async () => {
    const calls = fakeRoom();
    await join();
    quality.chooseCallQuality('hd');
    await Promise.resolve();
    media.setCallCamera(false);
    await wait();
    assert.equal(calls.at(-1)?.do, 'close');
    assert.equal(calls.media.live, false, 'kamera gerçekten durur');
  });
  test('kamera yeniden açılamazsa kapalı görünür, kendiliğinden denemez', async () => {
    const calls = fakeRoom();
    await join();
    media.leaveCallMedia();
    const broken = fakeRoom(undefined, 2);
    await join();
    quality.chooseCallQuality('hd');
    await wait();
    assert.deepEqual(names(broken), ['open', 'turn', 'close']);
    assert.equal(media.callCameraOn(), false);
    assert.equal(calls.length, 1);
  });
  test('sesli aramada seçim hiçbir şey açmaz', async () => {
    const calls = fakeRoom();
    await join(false);
    quality.chooseCallQuality('hd');
    await wait();
    assert.deepEqual(names(calls), []);
  });
  test('1080p vermeyen kamera 720p ayarıyla gönderir, durum söylenir', async () => {
    quality.chooseCallQuality('hd');
    const calls = fakeRoom({ width: 1280, height: 720 });
    await join();
    await wait();
    assert.deepEqual(names(calls), ['open', 'turn']);
    assert.equal(calls[1].publish?.videoEncoding.maxBitrate, 2_500_000);
    assert.equal(quality.callQualityState().noHd, true);
  });
  test('düşük veri modu açılınca süren arama 720p’ye iner, seçim durur', async () => {
    quality.chooseCallQuality('hd');
    const calls = fakeRoom();
    await join();
    quality.limitCallQuality(true);
    await wait();
    assert.equal(calls.at(-1)?.capture?.resolution?.height, 720);
    assert.equal(quality.callQualityState().chosen, 'hd');
  });
});

describe('Ekranlar ve sınırlar', () => {
  test('aramada ve Ayarlar’da seçilir', () => {
    assert.match(src('components/call-stage.tsx'), /<CallQualitySheet /);
    assert.match(src('app/ayarlar.tsx'), /<CallQualityChips /);
  });
  test('odanın kamerası küçük kalır, bu ayarı görmez', () => {
    const engine = src('lib/livekit-engine.ts');
    assert.match(engine, /resolution: VideoPresets\.h360\.resolution/);
    assert.doesNotMatch(engine, /call-quality/);
  });
  test('ses ayarları olduğu gibi', () => {
    assert.match(src('lib/call-media.ts'), /const CAPTURE = \{ echoCancellation: true, noiseSuppression: true, autoGainControl: true \};/);
  });
  test('ölçüm telefonda kalır: kaydedilmez, gönderilmez', () => {
    for (const f of ['lib/call-quality-core.ts', 'components/call-quality-sheet.tsx']) assert.doesNotMatch(src(f), /AsyncStorage|fetch\(|\bapi\(|reportError/, f);
  });
});
