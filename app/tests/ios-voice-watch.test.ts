/// <reference types="node" />
// iPhone: the room's voices after a phone call (lib/ios-voice-watch, lib/webrtc-globals, lib/livekit-engine rejoin).
// Owners' tester, 24 Dec 2026: after a call the room stayed silent until the app was closed and opened again.
import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { resolve } from 'node:path';

import { LOOK_MS, createVoiceWatch, timeToLook, type VoiceLook } from '@/lib/ios-voice-watch';

register('./mic-engine-hooks.mjs', import.meta.url);

const APP = resolve(import.meta.dirname, '..');
const read = (f: string) => readFileSync(resolve(APP, f), 'utf8');

/**
 * The phone as the shipped WebRTC runs it (audio_engine_device.mm, 150.7871.03): a new state is kept only when every
 * step worked, "play" while it believes it plays changes nothing, and a start needs the phone's audio free.
 */
function phone() {
  let call = false;
  let running = false;
  let enabled = false;
  let interrupted = false;
  let available = true;
  let log: string[] = [];
  /** How many more starts fail though the call is over. */
  let failing = 0;
  const start = () => {
    if (call || failing > 0) {
      if (!call) failing--;
      return false;
    }
    return (running = true);
  };
  return {
    log: () => log,
    clear: () => void (log = []),
    running: () => running,
    /** AudioState::AddReceivingStream: starts it only when WebRTC thinks it doesn't play. */
    voice() {
      if (!enabled && start()) enabled = true;
    },
    callBegins() {
      call = true;
      if (enabled) running = false;
      interrupted = true;
    },
    /** The call's end; `tries` starts fail (the phone still holds the audio). */
    callEnds(tries = 0) {
      call = false;
      failing = tries;
      if (interrupted && (!enabled || start())) interrupted = false;
    },
    /** AVAudioEngineConfigurationChange during the call: shut down whole, and the recovery fails. */
    configChange() {
      running = enabled = false;
      if (start()) enabled = true;
    },
    voicesGone() {
      running = enabled = false;
    },
    device: {
      running: () => running,
      believed: () => enabled && available,
      available: () => available,
      setAvailable: async (on: boolean) => {
        log.push(on ? 'on' : 'off');
        if (!on) {
          available = running = false;
          return;
        }
        if (enabled && !start()) throw new Error('start');
        available = true;
      },
      activate: async () => {
        log.push('activate');
        if (call) throw new Error('!pri');
      },
    },
  };
}
function setup(over: { due?: () => boolean; voices?: () => boolean; rejoin?: () => void } = {}) {
  const p = phone();
  let rejoins = 0;
  const watch = createVoiceWatch({
    device: p.device,
    due: over.due ?? (() => true),
    voices: over.voices ?? (() => true),
    rejoin: () => {
      rejoins++;
      over.rejoin?.();
    },
  });
  const looks = async (n: number) => {
    const out: VoiceLook[] = [];
    for (let i = 0; i < n; i++) out.push(await watch.look());
    return out;
  };
  return { p, watch, looks, rejoins: () => rejoins };
}

describe('iPhone: aramadan sonra oda sesi', () => {
  test('taklit: yeniden başlatma bir kez tutmazsa kütüphane kendi başına düzeltmez (hatanın kendisi)', () => {
    const p = phone();
    p.voice();
    p.callBegins();
    p.callEnds(1);
    p.voice();
    p.voice();
    assert.equal(p.running(), false);
    assert.equal(p.device.believed(), true, 'çalıyor sanıyor');
  });

  test('ses çalışırken hiçbir şeye dokunmaz', async () => {
    const { p, looks, rejoins } = setup();
    p.voice();
    assert.deepEqual(new Set(await looks(40)), new Set(['runs']));
    assert.deepEqual(p.log(), []);
    assert.equal(rejoins(), 0);
  });

  test('kütüphane arama sonunda kendisi başlatırsa karışmaz', async () => {
    const { p, looks } = setup();
    p.voice();
    await looks(1);
    p.callBegins();
    await looks(1);
    p.callEnds();
    await looks(5);
    assert.equal(p.running(), true);
    assert.deepEqual(p.log(), []);
  });

  test('takılan ses kapatılıp açılarak geri gelir', async () => {
    const { p, looks, rejoins } = setup();
    p.voice();
    await looks(1);
    p.callBegins();
    p.callEnds(1);
    assert.deepEqual(await looks(3), ['wait', 'restarted', 'runs']);
    assert.deepEqual(p.log(), ['activate', 'off', 'on']);
    assert.equal(p.running(), true);
    assert.equal(rejoins(), 0);
  });

  test('arama sürerken motor kapatılmaz: yalnız telefonun sesi boş mu diye sorar', async () => {
    const { p, looks } = setup();
    p.voice();
    await looks(1);
    p.callBegins();
    const seen = await looks(20);
    assert.ok(seen.includes('busy'));
    assert.ok(!p.log().includes('off'));
    p.callEnds();
    assert.equal(p.running(), true, 'kütüphanenin kendi başlatması yerinde');
  });

  test('ilk deneme de tutmazsa yarım kalmaz, bir sonraki bakışta açılır', async () => {
    const { p, looks } = setup();
    p.voice();
    await looks(1);
    p.callBegins();
    p.callEnds(2);
    const seen = await looks(4);
    assert.ok(seen.includes('failed'));
    assert.ok(seen.includes('restarted'));
    assert.equal(p.running(), true);
    assert.equal(p.device.available(), true);
  });

  test('aramada tümden kapanan motor: sesli odaya yeniden bağlanır, en çok iki kez', async () => {
    const one = setup({ rejoin: () => (one.p.voicesGone(), one.p.voice()) });
    one.p.voice();
    await one.looks(1);
    one.p.callBegins();
    one.p.configChange();
    one.p.callEnds();
    assert.equal(one.p.running(), false);
    assert.deepEqual(await one.looks(5), ['wait', 'wait', 'wait', 'rejoined', 'runs']);
    const never = setup();
    never.p.voice();
    await never.looks(1);
    never.p.voicesGone();
    await never.looks(60);
    assert.equal(never.rejoins(), 2);
  });

  test('mikrofonda kimse yokken, oda kapalıyken, uygulama arkadayken ve hiç çalışmamış telefonda bir şey yapmaz', async () => {
    const quiet = setup({ voices: () => false });
    quiet.p.voice();
    await quiet.looks(1);
    quiet.p.voicesGone();
    assert.deepEqual(new Set(await quiet.looks(20)), new Set(['idle']));
    const off = setup({ due: () => false });
    off.p.voice();
    off.p.callBegins();
    off.p.callEnds(1);
    assert.deepEqual(new Set(await off.looks(20)), new Set(['off']));
    const fresh = setup();
    assert.deepEqual(new Set(await fresh.looks(20)), new Set(['idle']));
    for (const x of [quiet, off, fresh]) assert.deepEqual([x.p.log(), x.rejoins()], [[], 0]);
  });

  test('ses çalışırken seyrek bakar (her bakış ekranı bekletir), dönünce ve ses yokken sık', () => {
    const looks = (found: VoiceLook, from: number, ms: number) => {
      let last = { at: from, found };
      let n = 0;
      for (let t = from + LOOK_MS; t <= from + ms; t += LOOK_MS) if (timeToLook(t, 0, last)) (n++, (last = { at: t, found }));
      return n;
    };
    assert.equal(looks('runs', 60_000, 60_000), 4, 'dakikada dört');
    assert.equal(looks('runs', 0, 15_000), 10, 'ekrana dönünce');
    assert.equal(looks('wait', 60_000, 15_000), 10, 'ses yokken');
    assert.equal(looks('busy', 60_000, 15_000), 10);
    assert.equal(timeToLook(900, 0, { at: -9_000, found: 'runs' }), false, 'ilk an kütüphanenin');
  });

  test('iki bakış üst üste binmez', async () => {
    const { p, watch, looks } = setup();
    p.voice();
    await looks(1);
    p.callBegins();
    p.callEnds(1);
    await looks(1);
    const both = await Promise.all([watch.look(), watch.look()]);
    assert.deepEqual(both, ['restarted', 'wait']);
  });

  test("yalnız iPhone'da, yalnız oda ya da arama açıkken bakar; Android'e dokunmaz", () => {
    const src = read('src/lib/webrtc-globals.ts');
    assert.match(src, /if \(!on \|\| Platform\.OS !== 'ios'\) return;[\s\S]{0,260}looking = setInterval\(\(\) => void lookAtVoices\(\), LOOK_MS\)/);
    assert.match(src, /due: \(\) => voiceAudio\.held\(\) > 0 && AppState\.currentState === 'active'/);
    const release = src.slice(src.indexOf('export async function releaseAudio'));
    assert.match(release, /lookAfterVoices\(false\)/);
  });
});

type G = { __os?: string; __newRoom: () => unknown };
const g = globalThis as unknown as G;
const settle = () => new Promise<void>((done) => setTimeout(done, 5));

describe('sesli odaya yeniden bağlanma: ses motoru', () => {
  const timer = globalThis.setInterval;
  beforeEach(() => void (globalThis.setInterval = ((f: () => void, ms: number) => timer(f, ms).unref()) as typeof setInterval));
  afterEach(() => {
    globalThis.setInterval = timer;
    g.__os = 'android';
  });

  test('önce eskisi kapanır, telefonun sesi arada bırakılmaz, mikrofon açık kalır', async () => {
    const steps: string[] = [];
    const mics: boolean[] = [];
    let n = 0;
    g.__newRoom = () => {
      const id = ++n;
      const r = {
        state: 'Disconnected',
        remoteParticipants: new Map([['a', { audioTrackPublications: new Map([['t', { track: { setVolume() {} }, isMuted: false }]]) }]]),
        localParticipant: {
          permissions: {}, attributes: {}, getTrackPublication: () => undefined, setAttributes: async () => {}, publishData: async () => {},
          setMicrophoneEnabled: async (on: boolean) => void (mics[id] = on),
        },
        on: () => r, prepareConnection: async () => {}, startAudio: async () => {},
        connect: async () => void ((r.state = 'Connected'), steps.push(`bağlandı ${id}`)),
        disconnect: async () => void ((r.state = 'Disconnected'), steps.push(`kapandı ${id}`)),
      };
      return r;
    };
    const { createLiveKitEngine } = await import('@/lib/livekit-engine');
    const engine = createLiveKitEngine({ url: 'wss://x', getToken: async () => 't', attachAudio: false, onRoomClosed: () => void steps.push('ses bırakıldı') });
    assert.equal(engine.voicesDue?.(), false, 'odada değilken');
    engine.connect('1');
    await settle();
    engine.setPublishing(true);
    await settle();
    assert.equal(engine.voicesDue?.(), true);
    engine.setPlaybackVolume?.(0);
    assert.equal(engine.voicesDue?.(), false, '"Oda sesi" kapalıyken');
    engine.setPlaybackVolume?.(1);
    steps.length = 0;
    engine.rejoin?.();
    engine.rejoin?.();
    await settle();
    assert.deepEqual(steps, ['kapandı 1', 'bağlandı 2']);
    assert.equal(mics[2], true);
    assert.equal(engine.stats().concurrent, 1);
    engine.disconnect();
    await settle();
    assert.equal(steps.at(-1), 'ses bırakıldı');
  });

  test('bağlanırken odadan çıkılırsa yenisi açılmaz', async () => {
    const { createLiveKitEngine } = await import('@/lib/livekit-engine');
    const engine = createLiveKitEngine({ url: 'wss://x', getToken: async () => 't', attachAudio: false });
    engine.connect('1');
    await settle();
    engine.rejoin?.();
    engine.disconnect();
    await settle();
    assert.equal(engine.stats().concurrent, 0);
    assert.equal(engine.voicesDue?.(), false);
  });

  test('odadayken sesli mesaj kaydedilirken denetim bekler: kaydın mikrofonunu elinden almaz', () => {
    const setup = readFileSync(resolve(import.meta.dirname, '../src/lib/voice-setup.ts'), 'utf8');
    assert.match(setup, /calling: \(\) =>[^\n]*phone_call[^\n]*\|\|[^\n]*\.recording/);
  });
});
