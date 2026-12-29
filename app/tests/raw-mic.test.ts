/// <reference types="node" />
// "Ham mikrofon" and "Hoparlörden çalanı duyur": music from the phone's own speaker (owner, 28 Dec 2026). Android records
// a room's mic as a phone call, and there many phones take out what their own speaker plays. Both open it as a plain
// recording instead. The switch must come before the mic opens, and nobody without them may ever get the plain one.
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./mic-engine-hooks.mjs', import.meta.url);

const g = globalThis as unknown as { __newRoom: (options: unknown) => unknown; __native?: Record<string, unknown> };
const settle = () => new Promise<void>((done) => setTimeout(done, 5));
const timer = globalThis.setInterval;
// The app reads its native module once, when it is first loaded: one stand-in for every test, playing the current one.
let phone = { plain: (_on: boolean) => {}, clean: (_track: string) => {} };
g.__native = {
  SimilarDenoise: {
    setEnabled: () => true,
    setPhoneNs: () => true,
    setPlainMic: (on: boolean) => (phone.plain(on), true),
    roomVoicesOut: (track: string) => (phone.clean(track), true),
  },
};
// The engine's own 2 s seat check would keep the test running.
beforeEach(() => void (globalThis.setInterval = ((f: () => void, ms: number) => timer(f, ms).unref()) as typeof setInterval));
afterEach(() => {
  globalThis.setInterval = timer;
});

/** The real engine; `opened`: how each mic opened, plain recording or not, with its echo cancelling. */
async function setup() {
  let plain = false;
  const opened: { plain: boolean; echo: boolean }[] = [];
  let id = 0;
  /** The mic tracks the room's voices were taken out of. */
  const cleaned: string[] = [];
  const track = { sender: undefined, mediaStreamTrack: { id: '' }, restartTrack: async (c: unknown) => open(c) };
  const open = (c: unknown) => {
    opened.push({ plain, echo: (c as { echoCancellation: boolean }).echoCancellation });
    track.mediaStreamTrack = { id: `mic${++id}` };
  };
  phone = { plain: (on) => void (plain = on), clean: (t) => void cleaned.push(t) };
  let pub: { track: typeof track } | undefined;
  const me = {
    permissions: {}, attributes: {}, getTrackPublication: () => pub, publishData: async () => {}, setAttributes: async () => {},
    unpublishTrack: async () => void (pub = undefined),
    setMicrophoneEnabled: async (want: boolean, capture: unknown) => {
      if (!want || pub) return;
      open(capture);
      pub = { track };
    },
  };
  const r = {
    state: 'Disconnected', remoteParticipants: new Map(), localParticipant: me, prepareConnection: async () => {}, startAudio: async () => {},
    on: () => r, connect: async () => void (r.state = 'Connected'), disconnect: async () => ((r.state = 'Disconnected'), void (pub = undefined)),
  };
  g.__newRoom = () => r;
  const { createLiveKitEngine } = await import('@/lib/livekit-engine');
  const { publishSeat } = await import('@/lib/live/room-bus');
  const engine = createLiveKitEngine({ url: 'wss://x', getToken: async () => 't', attachAudio: false });
  const enter = async () => {
    engine.connect('1');
    await settle();
    publishSeat(2);
    engine.setPublishing(true);
    await settle();
  };
  const mic = async (on: boolean) => (engine.setPublishing(on), await settle());
  return { engine, enter, mic, cleaned, take: () => opened.splice(0), isPlain: () => plain, has: () => !!pub };
}
const CALL = { plain: false, echo: true };
const PLAIN = { plain: true, echo: false };

test('normal konuşmada mikrofon hep eskisi gibi açılır', async () => {
  const { engine, enter, take } = await setup();
  await enter();
  engine.setNoiseSuppression?.(false);
  assert.deepEqual(take(), [CALL]);
  engine.disconnect();
});

test('mikrofondayken Ham mikrofon açılınca düz kayıt, kapanınca eskisi', async () => {
  const { engine, enter, take } = await setup();
  await enter();
  engine.setRawMic?.(true);
  await settle();
  engine.setRawMic?.(false);
  await settle();
  assert.deepEqual(take(), [CALL, PLAIN, CALL]);
  engine.disconnect();
});

test('Ham mikrofon açıkken odaya girilince ilk mikrofon da düz açılır', async () => {
  const { engine, enter, take } = await setup();
  engine.setRawMic?.(true);
  // The voice engine had not started when the switch was given: it is told again before the mic opens.
  (g.__native!.SimilarDenoise as { setPlainMic: (on: boolean) => boolean }).setPlainMic(false);
  await enter();
  assert.deepEqual(take(), [PLAIN]);
  engine.disconnect();
});

test('DJ modunun mikseri eski türünde açılır, Ham mikrofon açık olsa da', async () => {
  const { engine, enter, take } = await setup();
  engine.setRawMic?.(true);
  await enter();
  take();
  engine.setDjMode?.({ kbps: 96 });
  await settle();
  assert.deepEqual(take(), [{ plain: false, echo: false }]);
  engine.setDjMode?.(null);
  await settle();
  assert.deepEqual(take(), [PLAIN]);
  engine.disconnect();
});

test('Hoparlörden çalan: düz kayıt, odanın sesi mikrofondan silinir; Ham mikrofonda silinmez', async () => {
  const { engine, enter, take, cleaned } = await setup();
  await enter();
  engine.setSpeakerMusic?.(true);
  await settle();
  engine.setSpeakerMusic?.(false);
  await settle();
  assert.deepEqual(take(), [CALL, PLAIN, CALL]);
  assert.deepEqual(cleaned, ['mic2'], 'yalnız hoparlör müziği açıkken');
  engine.setRawMic?.(true);
  await settle();
  assert.deepEqual(take(), [PLAIN]);
  assert.equal(cleaned.length, 1);
  engine.disconnect();
});

test('mikrofon kapanınca düz kayıt bırakılır; bire bir arama eski türünde açar, mikrofon dönünce yeniden düz', async () => {
  const { engine, enter, mic, take, cleaned, isPlain, has } = await setup();
  engine.setSpeakerMusic?.(true);
  await enter();
  await mic(false);
  assert.equal(isPlain(), false, 'sonra açılan mikrofon (arama) eskisi gibi');
  assert.equal(has(), false, 'kayıt sürmez');
  await mic(true);
  assert.deepEqual(take(), [PLAIN, PLAIN]);
  assert.deepEqual(cleaned, ['mic1', 'mic2']);
  // Off and on at once: one mic, on.
  engine.setPublishing(false);
  engine.setPublishing(true);
  await settle();
  assert.equal(has(), true);
  assert.equal(take().at(-1)?.plain ?? true, true);
  engine.disconnect();
  assert.equal(isPlain(), false, 'odadan çıkınca geri verilir');
});

test('mikrofon kapalıyken açılan ya da kapatılan ayar, mikrofon açılınca geçerli olur', async () => {
  const { engine, enter, mic, take } = await setup();
  await enter();
  await mic(false);
  engine.setSpeakerMusic?.(true);
  await settle();
  assert.deepEqual(take(), [CALL], 'kapalı mikrofon açılmaz');
  await mic(true);
  assert.deepEqual(take(), [PLAIN]);
  await mic(false);
  engine.setSpeakerMusic?.(false);
  await mic(true);
  assert.deepEqual(take(), [CALL]);
  engine.disconnect();
});

test('iPhone ve eski uygulama: Ham mikrofonu kapatıp açmak mikrofonu bırakmaz, eskisi gibi', async () => {
  const full = g.__native!.SimilarDenoise as Record<string, unknown>;
  const { setPlainMic, ...old } = full;
  delete full.setPlainMic;
  try {
    const { engine, enter, mic, has, take } = await setup();
    engine.setRawMic?.(true);
    await enter();
    await mic(false);
    assert.equal(has(), true, 'yalnız susar');
    engine.setRawMic?.(false);
    await settle();
    assert.equal(has(), true);
    assert.deepEqual(take(), [{ plain: false, echo: false }, CALL]);
    engine.disconnect();
  } finally {
    Object.assign(full, old, { setPlainMic });
  }
});
