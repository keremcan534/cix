/// <reference types="node" />
// A call hung up while it was still connecting leaves nothing running on the phone: no camera, no microphone, no timer of
// the audio session (lib/call-media, lib/webrtc-globals).
import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./call-closing-hooks.mjs', import.meta.url);
process.env.EXPO_PUBLIC_LIVEKIT_URL = 'wss://x';

const g = globalThis as unknown as { __newRoom: () => unknown; __startSession: () => Promise<void> };
g.__startSession = async () => {};
/** After a call's stop the next start waits a little (lib/android-call-mode START_GAP_MS). */
const GAP = 900;
const settle = (ms = 20) => new Promise((done) => setTimeout(done, ms));
/** A step the test ends by itself. */
function gate() {
  let open = () => {};
  const wait = new Promise<void>((done) => (open = done));
  return { wait, open: async () => (open(), settle()) };
}

describe('bağlanırken kapatılan görüşme', () => {
  type Step = { startAudio?: Promise<void>; mic?: Promise<void> };
  const call = (step: Step) => {
    const used: string[] = [];
    const r = {
      state: 'Disconnected', remoteParticipants: new Map(), on: () => r, connect: async () => void (r.state = 'Connected'), disconnect: async () => void (r.state = 'Disconnected'),
      startAudio: () => step.startAudio ?? Promise.resolve(),
      localParticipant: {
        getTrackPublication: () => undefined,
        setMicrophoneEnabled: (on: boolean) => (on && used.push('mikrofon'), step.mic ?? Promise.resolve()),
        setCameraEnabled: async (on: boolean) => void (on && used.push('kamera')),
      },
    };
    g.__newRoom = () => r;
    return used;
  };

  test('sesi açılırken kapatılırsa ne mikrofon ne kamera açılır', async () => {
    const { joinCallMedia, leaveCallMedia } = await import('@/lib/call-media');
    const sound = gate();
    const used = call({ startAudio: sound.wait });
    void joinCallMedia(1, 't', true, 'u2');
    await settle();
    leaveCallMedia();
    await sound.open();
    assert.deepEqual(used, []);
    await settle(GAP);
  });

  test('mikrofon açılırken kapatılırsa kamera açılmaz', async () => {
    const { joinCallMedia, leaveCallMedia } = await import('@/lib/call-media');
    const mic = gate();
    const used = call({ mic: mic.wait });
    void joinCallMedia(2, 't', true, 'u2');
    await settle();
    assert.deepEqual(used, ['mikrofon']);
    leaveCallMedia();
    await mic.open();
    assert.deepEqual(used, ['mikrofon']);
    await settle(GAP);
  });

  test('kapatılmayan görüntülü görüşmede ikisi de açılır', async () => {
    const { joinCallMedia, leaveCallMedia } = await import('@/lib/call-media');
    const used = call({});
    void joinCallMedia(3, 't', true, 'u2');
    await settle();
    assert.deepEqual(used, ['mikrofon', 'kamera']);
    leaveCallMedia();
    await settle(GAP);
  });
});

describe('ses oturumu açılırken bırakılırsa', () => {
  const [set, clear] = [globalThis.setInterval, globalThis.clearInterval];
  let running = 0;
  beforeEach(() => {
    running = 0;
    globalThis.setInterval = (() => ++running) as unknown as typeof setInterval;
    globalThis.clearInterval = (() => void running--) as unknown as typeof clearInterval;
  });
  afterEach(() => {
    globalThis.setInterval = set;
    globalThis.clearInterval = clear;
  });

  test('2 saniyelik denetim sahipsiz çalışmaya devam etmez', async () => {
    const { holdAudio, releaseAudio } = await import('@/lib/webrtc-globals');
    const starting = gate();
    g.__startSession = () => starting.wait;
    void holdAudio('room');
    await settle();
    await releaseAudio('room');
    await starting.open();
    assert.equal(running, 0);
    g.__startSession = async () => {};
    await settle(GAP);
    await holdAudio('room');
    assert.equal(running, 1, 'açık odada denetim çalışır');
    await releaseAudio('room');
    assert.equal(running, 0);
  });
});
