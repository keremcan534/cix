/// <reference types="node" />
// Telefon sesi (lib/live/phone-sound, lib/livekit-engine, modules/similar-phone-sound; owners, 26 Dec 2026): the order of
// the start (server, Android's question, the voice engine), every way it ends, nobody heard who thinks they are silent,
// and the owners' own rule: the mic's and the room's sound settings stay exactly as they were.
import { afterEach, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { register } from 'node:module';
import { resolve } from 'node:path';

import type { DjMode } from '@/lib/audio-engine';
import type { DjState } from '@/lib/live/dj-live';

register('./mic-engine-hooks.mjs', import.meta.url);

const { QUIET_MS, VOICE_BACK_MS, createPhoneSound, endText, gainOf, quietWatch } = await import('@/lib/live/phone-sound');

const TEXTS = { title: 'a', text: 'b', stop: 'c', channel: 'd', pausedTitle: 'e', pausedText: 'f' };

/** The controller with a phone, a server and an engine that only write down what they are asked. */
function setup(over: { seat?: boolean; android?: string; refuse?: string } = {}) {
  const log: string[] = [];
  const env = { refuse: over.refuse, seat: over.seat ?? true, here: 'r1' as string | null, engine: { on: false, kbps: 0, stopped: null } as DjState };
  let changed = () => {};
  let moved = () => {};
  let ended: (why: 'user' | 'system' | 'error') => void = () => {};
  const engineIs = (s: DjState) => ((env.engine = s), changed());
  const p = createPhoneSound({
    ask: async (room, on) => {
      log.push(`server ${room} ${on}`);
      if (on && env.refuse) throw new Error(env.refuse);
      return { kbps: 96 };
    },
    phone: {
      start: async () => (log.push('android'), (over.android ?? 'on') as 'on'),
      stop: () => void log.push('stop'),
      set: (volume, voice) => void log.push(`set ${volume.toFixed(2)} ${voice}`),
      say: (title, text) => void log.push(`say ${title} ${text}`),
      onEnd: (l) => void (ended = l),
    },
    engine: {
      set: (m: DjMode | null) => {
        log.push(m ? `engine ${m.kbps} ${m.phone}` : 'engine off');
        if (m && env.seat) engineIs({ on: true, kbps: m.kbps, stopped: null, phone: true });
        else if (!m && env.engine.on) engineIs({ on: false, kbps: 0, stopped: null, phone: true });
      },
      state: () => env.engine,
      onState: (l) => void (changed = l),
    },
    here: () => env.here,
    seated: () => env.seat,
    onPlace: (l) => void (moved = l),
    micOff: () => void log.push('mic off'),
  });
  return { p, log, env, engineIs, place: (to: Partial<typeof env>) => (Object.assign(env, to), moved()), android: (why: 'user' | 'system' | 'error') => ended(why), take: () => log.splice(0) };
}

describe('telefon sesi: sıra', () => {
  test('önce sunucu, sonra Android’in sorusu, en son ses motoru', async () => {
    const { p, take } = setup();
    assert.equal(await p.start('r1', TEXTS), 'on');
    assert.deepEqual(take(), ['server r1 true', `set ${gainOf(0.8).toFixed(2)} true`, 'android', 'engine 96 true']);
    assert.equal(p.state().on, true);
    p.stop();
    assert.deepEqual(take(), ['engine off', 'stop', 'server r1 false']);
    assert.deepEqual(endText(p.state()), ['Telefon sesi kapandı.']);
  });

  test('sunucu istemezse Android hiç sormaz; Android’e hayır denirse odadaki yer geri verilir', async () => {
    const no = setup({ refuse: 'Odada şu an müzik çalıyor' });
    await assert.rejects(no.p.start('r1', TEXTS), /müzik çalıyor/);
    assert.deepEqual(no.take(), ['server r1 true']);
    assert.equal(no.p.state().starting, false, 'yeniden denenebilir');
    const refused = setup({ android: 'refused' });
    assert.equal(await refused.p.start('r1', TEXTS), 'refused');
    assert.deepEqual(refused.take().slice(-2), ['android', 'server r1 false']);
    assert.equal(refused.p.state().on, false);
  });

  test('Android sorarken mikrofondan inen ya da başka odaya geçenin sesi gitmez', async () => {
    const seat = setup({ seat: false });
    assert.equal(await seat.p.start('r1', TEXTS), 'seat');
    assert.deepEqual(seat.take().slice(-2), ['stop', 'server r1 false']);
    const moved = setup();
    moved.env.here = 'r2';
    assert.equal(await moved.p.start('r1', TEXTS), 'seat');
    assert.ok(!moved.take().some((x) => x.startsWith('engine')), 'yeni odada açılmaz');
  });

  test('DJ modu açıkken başlamaz; iki kez basılınca bir kez başlar', async () => {
    const { p, env, take } = setup();
    env.engine = { on: true, kbps: 96, stopped: null };
    assert.equal(await p.start('r1', TEXTS), 'mixer');
    assert.deepEqual(take(), []);
    env.engine = { on: false, kbps: 0, stopped: null };
    const [a, b] = await Promise.all([p.start('r1', TEXTS), p.start('r1', TEXTS)]);
    assert.deepEqual([a, b], ['on', 'busy']);
    assert.equal(take().filter((x) => x === 'android').length, 1);
  });
});

describe('telefon sesi: bitişi', () => {
  beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
  afterEach(() => mock.timers.reset());

  test('bildirimden ya da Android durdurunca oda ve sunucu da öğrenir', async () => {
    const { p, android, take } = setup();
    await p.start('r1', TEXTS);
    take();
    android('system');
    assert.deepEqual(take(), ['engine off', 'stop', 'server r1 false']);
    assert.match(endText(p.state())[0], /kilitlendi ya da Android durdurdu/);
    android('system');
    assert.deepEqual(take(), [], 'ikinci kez bir şey olmaz');
  });

  test('mikrofondan inince, yetki alınınca kendiliğinden biter', async () => {
    for (const [stopped, text] of [['seat', /Mikrofondan indiğin/], ['server', /üst yetkili/]] as const) {
      const { p, engineIs, take } = setup();
      await p.start('r1', TEXTS);
      take();
      engineIs({ on: false, kbps: 0, stopped, phone: true });
      assert.deepEqual(take(), ['stop']);
      assert.equal(p.state().on, false);
      assert.match(endText(p.state())[0], text);
    }
  });

  test('“Sesim de gitsin” kapalıyken biterse mikrofon da kapanır; ses ancak sonra serbest kalır', async () => {
    const { p, android, take } = setup();
    await p.start('r1', TEXTS);
    p.setVoice(false);
    assert.equal(take().at(-1), `set ${gainOf(0.8).toFixed(2)} false`);
    android('user');
    // Turned off first; the phone's part keeps the voice silent until told otherwise.
    assert.deepEqual(take(), ['engine off', 'mic off', 'stop', 'server r1 false']);
    assert.deepEqual(endText(p.state()), ['Telefon sesi kapandı.', 'Mikrofonun da kapandı.']);
    mock.timers.tick(VOICE_BACK_MS - 1);
    assert.deepEqual(take(), []);
    mock.timers.tick(1);
    assert.deepEqual(take(), [`set ${gainOf(0.8).toFixed(2)} true`]);
    // The next one starts with the voice on.
    await p.start('r1', TEXTS);
    assert.equal(p.state().voice, true);
    assert.equal(p.state().micOff, false);
  });

  test('ses düzeyi sınır içinde kalır, kapalıyken telefona bir şey söylenmez', async () => {
    const { p, take } = setup();
    p.setVolume(3);
    assert.equal(p.state().volume, 1);
    p.setVoice(false);
    assert.equal(p.state().voice, true, 'kapalıyken değişmez');
    assert.deepEqual(take(), []);
    await p.start('r1', TEXTS);
    p.setVolume(0);
    assert.equal(take().at(-1), 'set 0.00 true');
  });

  test('ses gelmiyor yazısı: iki şarkı arası beklenir', () => {
    const w = quietWatch(0);
    assert.equal(w(0, QUIET_MS - 1), false);
    assert.equal(w(0, QUIET_MS), true);
    assert.equal(w(0.2, QUIET_MS + 1000), false);
    assert.equal(w(0, QUIET_MS + 3000), false);
  });
});

describe('telefon sesi: duraklatma (1 Ocak 2027: izin her seferinde sorulmasın)', () => {
  beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
  afterEach(() => mock.timers.reset());
  const LOUD = gainOf(0.8).toFixed(2);
  const paused = async () => {
    const x = setup();
    await x.p.start('r1', TEXTS);
    x.take();
    x.p.pause();
    return x;
  };

  test('duraklatınca odaya ses gitmez ve yer boşalır, ama Android’in izni durur', async () => {
    const { p, take } = await paused();
    const log = take();
    assert.deepEqual(log, ['set 0.00 true', 'engine off', 'server r1 false', 'say e f']);
    assert.ok(!log.includes('stop'), 'izin bırakılmaz');
    assert.deepEqual([p.state().on, p.state().paused], [false, true]);
  });

  test('devam edince Android yeniden sormaz', async () => {
    const { p, take } = await paused();
    take();
    assert.equal(await p.resume(), 'on');
    assert.deepEqual(take(), ['server r1 true', 'engine 96 true', `set ${LOUD} true`, 'say a b']);
    assert.deepEqual([p.state().on, p.state().paused, p.state().starting], [true, false, false]);
  });

  test('Başlat da duraklatılmışken izni yeniden sormaz', async () => {
    const { p, take } = await paused();
    take();
    assert.equal(await p.start('r1', TEXTS), 'on');
    assert.ok(!take().includes('android'));
  });

  test('o arada odada müzik başladıysa devam etmez, izin yine durur', async () => {
    const { p, env, take } = await paused();
    take();
    env.refuse = 'Odada şu an müzik çalıyor';
    await assert.rejects(p.resume(), /müzik çalıyor/);
    assert.deepEqual(take(), ['server r1 true']);
    assert.deepEqual([p.state().paused, p.state().starting], [true, false]);
    env.refuse = undefined;
    assert.equal(await p.resume(), 'on');
  });

  test('duraklatılmışken mikrofondan inince, odadan çıkınca izin biter', async () => {
    for (const [to, text] of [[{ seat: false }, /Mikrofondan indiğin/], [{ here: null }, /Odadan çıktığın/], [{ here: 'r2' }, /Odadan çıktığın/]] as const) {
      const { p, place, take } = await paused();
      take();
      place({});
      assert.deepEqual(take(), [], 'yerimdeyken bir şey olmaz');
      place(to);
      assert.deepEqual(take(), ['stop']);
      assert.equal(p.state().paused, false);
      assert.match(endText(p.state())[0], text);
    }
  });

  test('Durdur, bildirim ve Android duraklatılmışken de bitirir', async () => {
    const mine = await paused();
    mine.take();
    mine.p.stop();
    assert.deepEqual(mine.take(), ['stop']);
    assert.deepEqual(endText(mine.p.state()), ['Telefon sesi kapandı.']);
    const his = await paused();
    his.take();
    his.android('system');
    assert.deepEqual(his.take(), ['stop']);
    assert.match(endText(his.p.state())[0], /Android durdurdu/);
  });

  test('devam edilirken durdurulursa açılmaz, yer geri verilir', async () => {
    const { p, take } = await paused();
    take();
    const going = p.resume();
    p.stop();
    assert.equal(await going, 'refused');
    assert.ok(!take().some((x) => x.startsWith('engine')));
    assert.deepEqual([p.state().on, p.state().paused, p.state().starting], [false, false, false]);
  });

  test('“Sesim de gitsin” kapalıysa duraklatınca da duyulmaz; bitince mikrofon kapanır', async () => {
    const { p, take } = setup();
    await p.start('r1', TEXTS);
    p.setVoice(false);
    take();
    p.pause();
    assert.equal(take()[0], 'set 0.00 false');
    p.setVolume(0.5);
    assert.equal(take().at(-1), 'set 0.00 false', 'çubuk duraklatılmış sesi açmaz');
    p.stop();
    assert.deepEqual(take(), ['mic off', 'stop']);
    mock.timers.tick(VOICE_BACK_MS);
    assert.deepEqual(take(), [`set ${gainOf(0.5).toFixed(2)} true`]);
  });

  test('duraklatılmışken DJ modu açılırsa izin biter, DJ’in sesi kısılmaz', async () => {
    const { p, engineIs, take } = setup();
    await p.start('r1', TEXTS);
    p.setVoice(false);
    p.pause();
    take();
    engineIs({ on: true, kbps: 96, stopped: null });
    assert.deepEqual(take(), [`set ${LOUD} true`, 'stop']);
    assert.equal(p.state().paused, false);
  });

  test('açık değilken duraklatma ve devam bir şey yapmaz', async () => {
    const { p, take } = setup();
    p.pause();
    assert.equal(await p.resume(), 'refused');
    assert.deepEqual(take(), []);
  });
});

type G = { __appState: (s: string) => void; __newRoom: (options: unknown) => unknown; __native?: Record<string, unknown> };
const g = globalThis as unknown as G;
const settle = () => new Promise<void>((done) => setTimeout(done, 5));

describe('telefon sesi: ses motoru', () => {
  const timer = globalThis.setInterval;
  // The engine's own 2 s seat check would keep the test running.
  beforeEach(() => void (globalThis.setInterval = ((f: () => void, ms: number) => timer(f, ms).unref()) as typeof setInterval));
  afterEach(() => void (globalThis.setInterval = timer));

  test('mikrofonun kendi ayarları hiç değişmez, yalnız izin kalitesi artar; kapanınca her şey eskisi gibi', async () => {
    const denoise: boolean[] = [];
    const phoneNs: boolean[] = [];
    g.__native = { SimilarDenoise: { setEnabled: (on: boolean) => (denoise.push(on), true), setPhoneNs: (on: boolean) => (phoneNs.push(on), true) } };
    const mics: { capture: unknown; publish: unknown }[] = [];
    const attributes: Record<string, string>[] = [];
    let pub: { track: { sender: undefined; restartTrack: () => Promise<void> } } | undefined;
    const on = new Map<string, (...a: unknown[]) => void>();
    const me = {
      permissions: {}, attributes: {} as Record<string, string>, getTrackPublication: () => pub, publishData: async () => {},
      setAttributes: async (a: Record<string, string>) => void attributes.push(a),
      unpublishTrack: async () => void (pub = undefined),
      setMicrophoneEnabled: async (want: boolean, capture: unknown, publish: unknown) => {
        if (!want || pub) return;
        mics.push({ capture, publish });
        pub = { track: { sender: undefined, restartTrack: async () => {} } };
      },
    };
    const r = {
      state: 'Disconnected', remoteParticipants: new Map(), localParticipant: me, prepareConnection: async () => {}, startAudio: async () => {},
      on: (e: string, l: (...a: unknown[]) => void) => (on.set(e, l), r),
      connect: async () => void (r.state = 'Connected'), disconnect: async () => void (r.state = 'Disconnected'),
    };
    g.__newRoom = () => r;
    const { createLiveKitEngine } = await import('@/lib/livekit-engine');
    const { publishSeat } = await import('@/lib/live/room-bus');
    const { djState } = await import('@/lib/live/dj-live');
    const engine = createLiveKitEngine({ url: 'wss://x', getToken: async () => 't', attachAudio: false });
    engine.connect('1');
    await settle();
    engine.setDjMode?.({ kbps: 96, phone: true });
    assert.equal(djState().on, false, 'mikrofonda değilken açılmaz');
    publishSeat(2);
    engine.setPublishing(true);
    await settle();
    denoise.length = phoneNs.length = 0;

    engine.setDjMode?.({ kbps: 96, phone: true });
    await settle();
    assert.deepEqual(djState(), { on: true, kbps: 96, stopped: null, phone: true });
    assert.equal(mics.length, 2);
    assert.deepEqual(mics[1].capture, mics[0].capture, 'yankı, gürültü ve ses ayarı aynı');
    assert.deepEqual(mics[1].publish, { audioPreset: { maxBitrate: 96_000 }, dtx: false, red: false });
    assert.ok(denoise.length && denoise.every(Boolean), 'gürültü engelleme açık kalır');
    assert.ok(phoneNs.length && phoneNs.every(Boolean));

    // "Gürültü Engelleme" and "Ham mikrofon" go on answering their own switches.
    engine.setNoiseSuppression?.(false);
    assert.equal(denoise.at(-1), false);
    engine.setNoiseSuppression?.(true);
    assert.equal(denoise.at(-1), true);

    engine.setDjMode?.(null);
    await settle();
    assert.equal(mics.length, 3);
    assert.deepEqual(mics[2], mics[0], 'izin kendisi de eskisi gibi');
    assert.deepEqual(attributes.at(-1), { dj: '' });
    assert.deepEqual([denoise.at(-1), phoneNs.at(-1)], [true, true]);

    // DJ modu itself is as it was: no voice processing at all.
    engine.setDjMode?.({ kbps: 96 });
    await settle();
    assert.deepEqual(mics[3].capture, { echoCancellation: false, noiseSuppression: false, autoGainControl: false });
    assert.equal(denoise.at(-1), false);
    publishSeat(null);
    assert.deepEqual(djState(), { on: false, kbps: 0, stopped: 'seat' });
    engine.disconnect();
    delete g.__native;
  });
});

describe('telefon sesi: Android parçası', () => {
  const APP = resolve(import.meta.dirname, '..');
  const read = (f: string) => readFileSync(resolve(APP, f), 'utf8').replace(/\r\n/g, '\n');
  const phone = (f: string) => read(`modules/similar-phone-sound/android/src/main/${f}`);
  const KT = 'java/expo/modules/similarphonesound/';

  test('servisin türü ve izni birlikte; Android 14 yoksa uygulamayı kapatır', () => {
    const manifest = phone('AndroidManifest.xml');
    assert.match(manifest, /FOREGROUND_SERVICE_MEDIA_PROJECTION/);
    assert.match(manifest, /foregroundServiceType="mediaProjection"/);
    const service = phone(`${KT}PhoneSoundService.kt`);
    const foreground = service.indexOf('startForeground(');
    assert.ok(foreground > 0 && foreground < service.indexOf('.getMediaProjection('), 'önce servis öne çıkar');
    assert.ok(service.indexOf('registerCallback(') < service.indexOf('PhoneCapture('));
  });

  test('duraklatınca bildirim “odaya gidiyor” demez, servis ve izin durur', () => {
    const service = phone(`${KT}PhoneSoundService.kt`);
    const say = service.slice(service.indexOf('private fun say('), service.indexOf('/** Over by itself'));
    assert.match(say, /\.notify\(NOTIFICATION_ID, build\(/);
    assert.doesNotMatch(say, /release|stopSelf|projection/);
    assert.match(phone(`${KT}SimilarPhoneSoundModule.kt`), /Function\("say"\)/);
  });

  test('uygulamanın kendi sesleri ve konuşmalar odaya geri gitmez', () => {
    const capture = phone(`${KT}PhoneCapture.kt`);
    assert.match(capture, /\.excludeUid\(Process\.myUid\(\)\)/);
    assert.doesNotMatch(capture, /USAGE_VOICE/);
  });

  test('kapalıyken mikrofonun yolu aynen eskisi: temizlemeden sonra bir şey yok', () => {
    const src = read('modules/similar-denoise/android/src/main/java/expo/modules/similardenoise/AiDenoise.java');
    assert.match(src, /private static volatile After after = null;/);
    assert.match(src, /if \(a == null \|\| buffer == null\) return;/);
    // After the cleaning, never before it: the music would be deleted as noise.
    assert.match(src, /process\(\(Integer\) args\[0\], \(Integer\) args\[1\], \(ByteBuffer\) args\[2\]\);\n\s+then\(/);
  });

  test('odanın mikrofonu, telefonun sesi alınıyor diye arka planda susmaz', () => {
    const src = read('modules/similar-room-service/android/src/main/java/expo/modules/similarroomservice/OtherMics.kt');
    assert.match(src, /clientAudioSource != MediaRecorder\.AudioSource\.REMOTE_SUBMIX && it\.clientAudioSessionId !in ours/);
  });

  test('iPhone’da yok', () => {
    assert.deepEqual(JSON.parse(read('modules/similar-phone-sound/expo-module.config.json')).platforms, ['android']);
    assert.equal(existsSync(resolve(APP, 'modules/similar-phone-sound/ios')), false);
  });
});
