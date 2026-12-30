/// <reference types="node" />
// The phone's mic let go for other apps while ours is in the background (lib/mic-yield, lib/livekit-engine,
// modules/similar-room-service OtherMics): owners' report 18 Dec 2026, WhatsApp voice notes silent while in a room.
import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { resolve } from 'node:path';

import { MIC_BACK_MS, holdSender, micAgainMs, micHeld, senderHeld } from '@/lib/mic-yield';

register('./mic-engine-hooks.mjs', import.meta.url);

const APP = resolve(import.meta.dirname, '..');
const read = (f: string) => readFileSync(resolve(APP, f), 'utf8');

describe('mikrofon başka uygulamalara: karar', () => {
  const base = { platform: 'android', away: false, want: false, others: false };

  test('ekrandayken hiçbir şey değişmez; açık mikrofon hep bizde', () => {
    assert.equal(micHeld(base, true), true);
    assert.equal(micHeld(base, false), false, 'kapalıyken kendiliğinden kayda başlamaz');
    assert.equal(micHeld({ ...base, want: true, others: true }, false), true);
  });

  test('arka planda mikrofonum kapalıysa kayıt bırakılır (iki platformda)', () => {
    for (const platform of ['android', 'ios']) assert.equal(micHeld({ ...base, platform, away: true }, true), false);
  });

  test('arka planda mikrofonum açıksa göndermeye devam; başka uygulama kaydederken ona bırakılır', () => {
    assert.equal(micHeld({ ...base, away: true, want: true }, true), true);
    assert.equal(micHeld({ ...base, away: true, want: true, others: true }, true), false);
    assert.equal(micHeld({ ...base, away: true, want: true }, false), true);
  });

  // Owners, 27 Dec 2026: in a phone or WhatsApp call the phone's mic is the call's, on screen or not.
  test('dış aramada kayıt hep bırakılır; bitince açık mikrofon geri gelir, kapalı olan kapalı kalır', () => {
    for (const away of [true, false]) for (const want of [true, false]) assert.equal(micHeld({ ...base, away, want, call: true }, true), false);
    assert.equal(micHeld({ ...base, want: true, call: false }, false), true);
    assert.equal(micHeld({ ...base, call: false }, false), false);
  });

  test('iPhone arka planda kayda başlatmaz, süren kaydı da kesmez', () => {
    const ios = { ...base, platform: 'ios', away: true, want: true };
    assert.equal(micHeld(ios, true), true);
    assert.equal(micHeld(ios, false), false);
  });

  // Owners, 30 Dec 2026: the room heard the WhatsApp voice message recorded on an iPhone.
  test('iPhone: uygulamadan çıkınca susturulan mikrofonun kaydı bırakılmaz, dönünce hemen açılabilsin', () => {
    const ios = { ...base, platform: 'ios', away: true, kept: true };
    assert.equal(micHeld(ios, true), true);
    assert.equal(micHeld({ ...ios, kept: false }, true), false, 'kendi kapattığı mikrofon bırakılır');
    assert.equal(micHeld({ ...ios, platform: 'android' }, true), false);
  });

  test('gönderici: başarısız değişiklik geri alınır, aynı durumda çağrı yapılmaz', async () => {
    const enc = { active: true };
    let calls = 0;
    const sender = { getParameters: () => ({ encodings: [enc] }), setParameters: async () => void (calls++, assert.fail('yok')) };
    await holdSender(sender, true);
    assert.equal(calls, 0);
    await assert.rejects(holdSender(sender, false));
    assert.equal(senderHeld(sender), true);
  });
});

type G = { __os?: string; __appState: (s: string) => void; __newRoom: () => unknown };
const g = globalThis as unknown as G;
const settle = () => new Promise<void>((done) => setTimeout(done, 5));

/**
 * The real engine in a fake room: `rec` is whether the mic is held for the room, `open` what the room hears, `phone`
 * whether the phone records. As Android's WebRTC does it: a mic that opens starts the recording even when it is let go.
 */
async function enter() {
  const enc = { active: true };
  let phone = false;
  const sender = { getParameters: () => ({ encodings: [enc] }), setParameters: async () => void (phone = enc.active && !track.muted) };
  const track = {
    sender, muted: false,
    mute: async () => void ((track.muted = true), (phone = false)),
    unmute: async () => void (track.muted && ((track.muted = false), (phone = true))),
  };
  let pub: { track: typeof track } | undefined;
  const me = {
    permissions: {}, attributes: {}, getTrackPublication: () => pub, setAttributes: async () => {}, publishData: async () => {},
    setMicrophoneEnabled: async (on: boolean) => {
      if (on && !pub) {
        pub = { track };
        phone = true;
      }
      if (pub) await (on ? track.unmute() : track.mute());
    },
  };
  const r = {
    state: 'Disconnected', remoteParticipants: new Map(), localParticipant: me, on: () => r, prepareConnection: async () => {}, startAudio: async () => {},
    connect: async () => void (r.state = 'Connected'), disconnect: async () => void (r.state = 'Disconnected'),
  };
  g.__newRoom = () => r;
  let others: ((on: boolean) => void) | undefined;
  let failed = () => {};
  const { createLiveKitEngine } = await import('@/lib/livekit-engine');
  const engine = createLiveKitEngine({
    url: 'wss://x', getToken: async () => 't', attachAudio: false,
    shareMic: (l) => ((others = l), () => void (others = undefined)),
    onMicFailed: (l) => void (failed = l),
  });
  engine.connect('1');
  await settle();
  return {
    engine,
    mic: async (on: boolean) => (engine.setPublishing(on), settle()),
    app: async (s: 'active' | 'background') => (g.__appState(s), settle()),
    other: async (on: boolean) => (others?.(on), settle()),
    watching: () => others !== undefined,
    // The phone couldn't open the mic (or it stopped by itself): nothing is recorded, though the sender says so.
    fail: async () => ((phone = false), failed(), settle()),
    rec: () => pub !== undefined && enc.active,
    open: () => pub !== undefined && enc.active && !track.muted,
    phone: () => phone,
  };
}

describe('mikrofon başka uygulamalara: ses motoru', () => {
  const timer = globalThis.setInterval;
  // The engine's own 2 s seat check would keep the test running.
  beforeEach(() => void (globalThis.setInterval = ((f: () => void, ms: number) => timer(f, ms).unref()) as typeof setInterval));
  afterEach(() => {
    globalThis.setInterval = timer;
    g.__os = 'android';
    g.__appState('active');
  });

  test('kapatılmış mikrofon arka planda kaydı bırakır; dönünce kendiliğinden açılmaz, dokununca açılır', async () => {
    const p = await enter();
    await p.mic(true);
    await p.mic(false);
    assert.equal(p.rec(), true, 'ekrandayken eskisi gibi');
    await p.app('background');
    assert.equal(p.rec(), false);
    await p.app('active');
    assert.equal(p.rec(), false);
    await p.mic(true);
    assert.equal(p.open(), true);
    p.engine.disconnect();
  });

  test('açık mikrofon: başka uygulama kaydederken bırakılır, bitince arka planda geri gelir', async () => {
    const p = await enter();
    await p.mic(true);
    await p.app('background');
    assert.equal(p.open(), true, 'arka planda göndermeye devam');
    await p.other(true);
    assert.equal(p.rec(), false);
    await p.other(false);
    assert.equal(p.rec(), false, 'hemen değil');
    await new Promise((done) => setTimeout(done, MIC_BACK_MS + 50));
    assert.equal(p.open(), true);
    await p.app('active');
    assert.equal(p.watching(), false);
    p.engine.disconnect();
  });

  test('başka uygulama hâlâ kaydederken uygulamaya dönülürse mikrofon hemen geri gelir', async () => {
    const p = await enter();
    await p.mic(true);
    await p.app('background');
    await p.other(true);
    await p.app('active');
    assert.equal(p.open(), true);
    p.engine.disconnect();
  });

  // 30 Dec 2026, seen on the virtual phone: two apps opened the mic at once and shut each other out; the room showed my mic
  // on, and nobody could hear me until I left.
  test('açılamayan mikrofon kendiliğinden yeniden açılır; bu arada kapatılan açılmaz', async () => {
    const p = await enter();
    await p.mic(true);
    await p.fail();
    await p.fail();
    assert.equal(p.phone(), false, 'hemen değil');
    await new Promise((done) => setTimeout(done, micAgainMs(0) + 50));
    assert.equal(p.phone(), true);
    assert.equal(p.open(), true);
    await p.fail();
    await p.mic(false);
    await new Promise((done) => setTimeout(done, micAgainMs(1) + 50));
    assert.equal(p.phone(), false);
    p.engine.disconnect();
  });

  // Owners, 30 Dec 2026: "kişi arka plandayken de açılmasın sonra".
  test('açılamayan mikrofon arka planda asla denenmez; uygulamaya dönünce açılır, arada kapatıldıysa açılmaz', async () => {
    const p = await enter();
    await p.mic(true);
    await p.fail();
    await p.app('background');
    await new Promise((done) => setTimeout(done, micAgainMs(0) + 50));
    assert.equal(p.phone(), false, 'önce bozulup sonra çıkınca');
    await p.app('active');
    assert.equal(p.phone(), true);
    await p.app('background');
    await p.fail();
    await new Promise((done) => setTimeout(done, micAgainMs(1) + 50));
    assert.equal(p.phone(), false, 'arka plandayken bozulunca');
    await p.mic(false);
    await p.app('active');
    assert.equal(p.phone(), false, 'kapattığı mikrofon kapalı kalır');
    p.engine.disconnect();
  });

  test('yeniden denemenin arası açılır, en çok 8 saniye', () => {
    assert.deepEqual([0, 1, 2, 3, 9].map(micAgainMs), [1000, 2000, 4000, 8000, 8000]);
  });

  test('bırakılmışken kapatılan mikrofon kayıt bitince açılmaz', async () => {
    const p = await enter();
    await p.mic(true);
    await p.app('background');
    await p.other(true);
    await p.mic(false);
    await p.other(false);
    await new Promise((done) => setTimeout(done, MIC_BACK_MS + 50));
    assert.equal(p.rec(), false);
    p.engine.disconnect();
  });

  test('başka uygulama kaydederken kapatılıp açılan mikrofon onu susturmaz; o bitince açılır', async () => {
    // The room bubble over the other app turns my mic off and on. Found on a release build, 19 Dec 2026: the phone
    // recorded for the room again, and the other app's voice note went silent.
    const p = await enter();
    await p.mic(true);
    await p.app('background');
    await p.other(true);
    await p.mic(false);
    await p.mic(true);
    assert.equal(p.phone(), false, 'telefon o uygulama için kaydeder');
    await p.other(false);
    await new Promise((done) => setTimeout(done, MIC_BACK_MS + 50));
    assert.equal(p.phone(), true);
    assert.equal(p.open(), true);
    p.engine.disconnect();
  });

  test('o kaydederken açılan mikrofon, uygulamaya dönünce hemen açılır', async () => {
    const p = await enter();
    await p.mic(true);
    await p.mic(false);
    await p.app('background');
    await p.other(true);
    await p.mic(true);
    assert.equal(p.phone(), false);
    await p.app('active');
    assert.equal(p.phone(), true);
    assert.equal(p.open(), true);
    p.engine.disconnect();
  });

  test('geri alınırken hızlı aç-kapa: son söz kapalıysa kapalı kalır', async () => {
    const p = await enter();
    await p.mic(true);
    await p.mic(false);
    await p.app('background');
    await p.app('active');
    p.engine.setPublishing(true);
    p.engine.setPublishing(false);
    await settle();
    assert.equal(p.open(), false);
    p.engine.disconnect();
  });

  test('dış arama: ekrandayken de kayıt bırakılır, bitince mikrofon gerçekten yeniden kaydeder', async () => {
    const p = await enter();
    await p.mic(true);
    p.engine.setOutsideCall?.(true);
    await p.mic(false);
    assert.deepEqual([p.phone(), p.open(), p.rec()], [false, false, false]);
    p.engine.setOutsideCall?.(false);
    await p.mic(true);
    assert.deepEqual([p.phone(), p.open()], [true, true]);
    p.engine.disconnect();
  });

  test('dış arama arka planda gelir, WhatsApp kaydederken odaya dönülür: mikrofon arama bitene kadar onun', async () => {
    const p = await enter();
    await p.mic(true);
    await p.app('background');
    p.engine.setOutsideCall?.(true);
    await p.mic(false);
    await p.other(true);
    await p.app('active');
    assert.deepEqual([p.phone(), p.open(), p.rec()], [false, false, false]);
    p.engine.setOutsideCall?.(false);
    await p.mic(true);
    assert.deepEqual([p.phone(), p.open()], [true, true]);
    p.engine.disconnect();
  });

  test('odadan çıkınca başka uygulamalar izlenmez', async () => {
    const p = await enter();
    await p.app('background');
    assert.equal(p.watching(), true);
    p.engine.disconnect();
    assert.equal(p.watching(), false);
  });

  test('iPhone: açık mikrofon arka planda kesilmez', async () => {
    g.__os = 'ios';
    const p = await enter();
    await p.mic(true);
    await p.app('background');
    assert.equal(p.open(), true);
    p.engine.disconnect();
  });

  test('iPhone: uygulamadan çıkınca oda duymaz, kayıt sürer; dönünce mikrofon açılır', async () => {
    g.__os = 'ios';
    const p = await enter();
    assert.equal(p.engine.capabilities.mutesAway, true);
    await p.mic(true);
    await p.app('background');
    p.engine.setPublishing(false, true);
    await settle();
    assert.deepEqual([p.open(), p.rec()], [false, true]);
    await p.app('active');
    await p.mic(true);
    assert.equal(p.open(), true);
    // A call meanwhile: the recording is let go, as before.
    await p.app('background');
    p.engine.setPublishing(false, true);
    await settle();
    p.engine.setPublishing(false);
    await settle();
    assert.equal(p.rec(), false);
    p.engine.disconnect();
  });

  test('Android: uygulamadan çıkınca mikrofon kapanmaz', async () => {
    const p = await enter();
    assert.equal(p.engine.capabilities.mutesAway, false);
    p.engine.disconnect();
  });
});

describe('mikrofon başka uygulamalara: yerel modül', () => {
  const dir = 'modules/similar-room-service/';
  const kt = `${dir}android/src/main/java/expo/modules/similarroomservice/`;

  test('Android kayıtları dinler, kendi kaydımızı ayırır, okuyamazsa mikrofona dokunmaz', () => {
    const src = read(`${kt}OtherMics.kt`);
    assert.match(src, /registerAudioRecordingCallback/);
    assert.match(src, /unregisterAudioRecordingCallback/);
    assert.match(src, /clientAudioSessionId !in ours/);
    assert.match(src, /catch \(e: Throwable\) \{[\s\S]*?false\s*\}/);
    assert.match(read(`${kt}SimilarRoomServiceModule.kt`), /Events\("onBubble", "onOtherMic", "onOutsideCall", "onOtherSound", "onMicFailed"\)[\s\S]*Function\("watchMics"\)/);
    assert.match(read(`${dir}index.ts`), /typeof native\?\.watchMics !== 'function'/);
  });

  test('odaya bağlı; görüşme modu ve arka plan servisi yerinde', () => {
    assert.match(read('src/lib/voice-setup.ts'), /shareMic: watchOtherMics/);
    assert.match(read('src/lib/voice-setup.ts'), /onMicFailed: watchMicFailures/);
    assert.match(read('src/lib/webrtc-globals.ts'), /restoreCallMode\(\)/);
  });
});
