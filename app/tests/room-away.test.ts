/// <reference types="node" />
// A room whose connection is gone for long while the app is away lets go of the phone's audio session (and with it the
// background service and its wake lock); the room is joined again when asked (lib/livekit-engine rest). When it is asked:
// tests/room-session.test.ts.
import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./mic-engine-hooks.mjs', import.meta.url);

type FakeRoom = { state: string; connects: number };
const g = globalThis as unknown as { __newRoom: () => unknown };
const settle = () => new Promise((done) => setTimeout(done, 20));

async function setup() {
  const rooms: FakeRoom[] = [];
  g.__newRoom = () => {
    const me = { permissions: {}, attributes: {}, getTrackPublication: () => undefined, setAttributes: async () => {}, publishData: async () => {}, setMicrophoneEnabled: async () => {} };
    const r = {
      state: 'Disconnected', connects: 0, remoteParticipants: new Map(), localParticipant: me, on: () => r, prepareConnection: async () => {}, startAudio: async () => {},
      connect: async () => void ((r.state = 'Connected'), r.connects++), disconnect: async () => void (r.state = 'Disconnected'),
    };
    rooms.push(r);
    return r;
  };
  const audio = { on: 0, opens: 0 };
  let token: () => Promise<string> = async () => 't';
  const { createLiveKitEngine } = await import('@/lib/livekit-engine');
  const engine = createLiveKitEngine({
    url: 'wss://x',
    getToken: () => token(),
    attachAudio: false,
    onRoomOpen: () => void ((audio.on = 1), audio.opens++), // held once however often it is asked (webrtc-globals)
    onRoomClosed: () => void (audio.on = 0),
  });
  engine.connect('1');
  await settle();
  return { engine, rooms, audio, now: () => rooms[rooms.length - 1], tokens: (f: () => Promise<string>) => void (token = f) };
}

describe('arka planda uzun süre bağlantısız kalan oda (ses motoru)', () => {
  const timer = globalThis.setInterval;
  // The engine's own 2 s seat check would keep the test running.
  beforeEach(() => void (globalThis.setInterval = ((f: () => void, ms: number) => timer(f, ms).unref()) as typeof setInterval));
  afterEach(() => void (globalThis.setInterval = timer));

  test('ses oturumu bırakılır, odada kalınır; yeniden bağlanınca ses geri alınır', async () => {
    const p = await setup();
    assert.deepEqual([p.audio.on, p.now().state], [1, 'Connected']);
    p.now().state = 'Disconnected'; // LiveKit gave up on the connection
    p.engine.rest!();
    await settle();
    assert.equal(p.audio.on, 0, 'telefon uyuyabilir');
    assert.equal(p.engine.stats().roomId, '1');
    assert.equal(p.engine.reconnect(), true);
    await settle();
    assert.deepEqual([p.audio.on, p.audio.opens, p.now().state], [1, 2, 'Connected']);
    p.engine.disconnect();
    await settle();
    assert.equal(p.audio.on, 0);
  });

  test('bağlı odanın sesi bırakılmaz', async () => {
    const p = await setup();
    p.engine.rest!();
    await settle();
    assert.deepEqual([p.audio.on, p.now().state, p.rooms.length], [1, 'Connected', 1]);
    p.engine.disconnect();
    await settle();
  });

  test('o sırada süren bir katılım sonradan sessizce bağlanmaz', async () => {
    const p = await setup();
    p.now().state = 'Disconnected';
    let give = (_: string) => {};
    p.tokens(() => new Promise((done) => (give = done)));
    p.engine.reconnect();
    await settle();
    p.engine.rest!();
    await settle();
    give('late');
    await settle();
    assert.equal(p.audio.on, 0);
    assert.deepEqual(p.rooms.map((r) => r.state), ['Disconnected', 'Disconnected']);
    p.engine.disconnect();
    await settle();
  });
});
