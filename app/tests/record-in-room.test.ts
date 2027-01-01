/// <reference types="node" />
// A voice message recorded while in a room (owners, 1 Jan 2027: "sesli mesaj için gönderime basınca odadaki miki kapatıp
// sesli mesajı atacaktı ve mesaj atma bitince odadaki miki tekrar açacaktı"): lib/room-take, lib/room-session voiceTake,
// lib/livekit-engine setRecording, lib/mic-yield.
import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { resolve } from 'node:path';

register('./mic-engine-hooks.mjs', import.meta.url);

const APP = resolve(import.meta.dirname, '..');
const read = (f: string) => readFileSync(resolve(APP, f), 'utf8');
const g = globalThis as unknown as { __os?: string; __appState: (s: string) => void; __newRoom: () => unknown };
const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
};

// The engine looks at the mic every few seconds for as long as the app lives: the test must not.
const timer = globalThis.setInterval;
globalThis.setInterval = ((f: () => void, ms: number) => timer(f, ms).unref()) as unknown as typeof setInterval;

const S = await import('@/lib/room-session');
const { createLiveKitEngine } = await import('@/lib/livekit-engine');
const { createRoomTake } = await import('@/lib/room-take');
const { micHeld } = await import('@/lib/mic-yield');
const s = () => S.getSession().session!;

/** What happened on the phone, in order. */
let log: string[] = [];
const enc = { active: true };
let pub: { track: { isMuted: boolean } } | undefined;
function phone() {
  const sender = {
    getParameters: () => ({ encodings: [{ ...enc }] }),
    setParameters: async (p: { encodings: { active: boolean }[] }) => {
      enc.active = p.encodings[0].active;
      log.push(enc.active ? 'oda kaydı başlar' : 'oda kaydı durur');
    },
  };
  const track = { isMuted: false, sender, mute: async () => void (track.isMuted = true), unmute: async () => void (track.isMuted = false) };
  const me = {
    permissions: {}, attributes: {}, getTrackPublication: () => pub, setAttributes: async () => {}, publishData: async () => {},
    setMicrophoneEnabled: async (on: boolean) => {
      if (on) pub ??= { track };
      if (pub) track.isMuted = !on;
    },
  };
  const r = {
    state: 'Disconnected', remoteParticipants: new Map(), localParticipant: me, prepareConnection: async () => {}, startAudio: async () => {},
    on: () => r, connect: async () => void (r.state = 'Connected'), disconnect: async () => void (r.state = 'Disconnected'),
  };
  g.__newRoom = () => r;
}
/** The room really hears me. */
const open = () => !!pub && !pub.track.isMuted && enc.active;

/** expo-audio's recorder. `refuse`: the phone doesn't open it. */
function recorder(refuse = false) {
  let on = false;
  return {
    get isRecording() { return on; },
    get currentTime() { return on ? 2 : 0; },
    uri: 'file:///k.m4a',
    async prepareToRecordAsync() {
      if (refuse) throw new Error('mikrofon yok');
    },
    record() {
      on = true;
      log.push(`mesaj kaydı başlar${open() ? ' (oda duyuyor)' : ''}`);
    },
    async stop() {
      on = false;
      log.push('mesaj kaydı biter');
    },
    kill: () => void (on = false),
  };
}

beforeEach(async () => {
  g.__os = 'android';
  S.resetSession();
  log = [];
  enc.active = true;
  pub = undefined;
  phone();
  S.setEngine(createLiveKitEngine({ url: 'wss://x', getToken: async () => 't', attachAudio: false, shareMic: () => () => {}, onEvent: S.engineEvent, onRecorded: async () => void log.push('ses düzeni geri') }));
  S.openRoom('r1', { title: 'Oda', cover: '' });
  await settle();
});
afterEach(() => g.__appState('active'));

async function talk() {
  S.reportRoomState('r1', { joined: true, seated: true });
  S.setMicWant(true);
  await settle();
  assert.equal(open(), true);
}
const take = (rec = recorder()) => createRoomTake(rec, () => void log.push('kayıt düzeni'));

describe('odadayken sesli mesaj kaydı', () => {
  for (const os of ['android', 'ios'])
    test(`${os}: önce oda mikrofonu bırakılır, sonra kayıt başlar; bitince oda yeniden duyar`, async () => {
      g.__os = os;
      await talk();
      const t = take();
      await t.start();
      assert.deepEqual(log, ['oda kaydı durur', 'kayıt düzeni', 'mesaj kaydı başlar']);
      assert.deepEqual([open(), s().seated, s().status, S.hearing(s())], [false, true, 'connected', false], 'yerinde, bağlı, oda sessiz');
      await t.stop();
      await settle();
      assert.deepEqual(log.slice(3), ['mesaj kaydı biter', 'ses düzeni geri', 'oda kaydı başlar']);
      assert.deepEqual([open(), S.hearing(s())], [true, true]);
    });

  test('kapalı mikrofon ve kapalı oda sesi kapalı kalır', async () => {
    await talk();
    S.setMicWant(false);
    S.setRoomSound(false);
    await settle();
    const t = take();
    await t.start();
    await t.stop();
    await settle();
    assert.deepEqual([open(), s().micWant, s().soundOff, S.hearing(s())], [false, false, true, false]);
  });

  test('kayıt başlamazsa oda hemen geri gelir', async () => {
    await talk();
    await assert.rejects(take(recorder(true)).start());
    await settle();
    assert.deepEqual([open(), s().interruption], [true, null]);
  });

  test('telefon kaydı durdurursa: bitince geri gelir', async () => {
    await talk();
    const rec = recorder();
    const t = take(rec);
    await t.start();
    await t.look();
    rec.kill();
    assert.equal((await t.look()).state, 'lost');
    await t.stop();
    await settle();
    assert.equal(open(), true);
  });

  test('kayıt sırasında susturulan ya da mikten indirilen kendiliğinden açılmaz', async () => {
    await talk();
    const t = take();
    await t.start();
    S.reportRoomState('r1', { modMuted: true });
    await t.stop();
    await settle();
    assert.equal(open(), false, 'susturuldu');
    S.reportRoomState('r1', { modMuted: false });
    await settle();
    const u = take();
    await u.start();
    S.reportRoomState('r1', { seated: false });
    await u.stop();
    S.reportRoomState('r1', { seated: true });
    await settle();
    assert.deepEqual([open(), s().micWant], [false, false], 'sonra oturduğu mikrofon da kapalı gelir');
  });

  test('kayıt sırasında arama gelirse arama kuralı geçerlidir', async () => {
    await talk();
    const t = take();
    await t.start();
    S.phoneCall(true);
    await t.stop();
    await settle();
    assert.deepEqual([open(), s().interruption], [false, 'phone_call']);
    S.phoneCall(false);
    await settle();
    assert.equal(open(), true);
  });

  test('dinleme ile kayıt üst üste: ikisi de bitince döner', async () => {
    await talk();
    S.audioFocus(true, 'm1');
    const t = take();
    await t.start();
    S.audioFocus(false, 'm1');
    await settle();
    assert.equal(open(), false);
    await t.stop();
    await settle();
    assert.equal(open(), true);
  });

  test('oda dışında başlayan kayıt sürerken girilen oda sessizdir', async () => {
    S.endRoom('left');
    await settle();
    const t = take();
    await t.start();
    S.openRoom('r2', { title: 'Oda 2', cover: '' });
    await settle();
    assert.equal(S.hearing(s()), false);
    await t.stop();
    await settle();
    assert.equal(S.hearing(s()), true);
  });

  test('ses motoru yanıt vermezse kayıt yine başlar', async () => {
    S.setEngine({ capabilities: {}, stats: () => ({}), setPublishing: () => {}, setRoute: () => {}, setRecording: () => new Promise(() => {}) } as unknown as Parameters<typeof S.setEngine>[0]);
    const t = take();
    await t.start();
    assert.equal(log.at(-1), 'mesaj kaydı başlar');
    await t.stop();
  });

  test('kayıtta telefon odaya kayıt yapmaz, ekranda da arka planda da', () => {
    for (const platform of ['android', 'ios']) for (const away of [true, false]) for (const want of [true, false]) assert.equal(micHeld({ platform, away, want, others: false, recording: true }, true), false);
  });

  test('durum yazısı dinleme değil kayıt der', async () => {
    const t = take();
    await t.start();
    assert.equal(s().recording, true);
    await t.stop();
    assert.equal(s().recording, false);
  });
});

describe('kayıt yapan her ekran', () => {
  test('özel mesaj, aile ve ajans sohbeti, ses tanıtımı: odadayken reddetmez, odayı geri verir', () => {
    for (const f of ['dm-voice', 'family-chat-live', 'voice-intro']) {
      const src = read(`src/components/${f}.tsx`);
      assert.match(src, /createRoomTake\(recorder, mixForTake\)/, f);
      assert.match(src, /useLeaveInRoom\(/, f);
      assert.doesNotMatch(src, /Odadayken (sesli mesaj|ses kaydı)|voiceAudio\.held\(\)/, f);
      assert.match(src, /voiceAudio\.has\('call'\)|busy\('record'\)/, f);
    }
  });
});
