/// <reference types="node" />
// The room's sound mends itself (owners, 30 Dec 2026: "ses ile ilgili bir sorun kalmasın artık"): a mic the room shows on
// is really sent, one shown off is not, and a session never stays "reconnecting" on a voice connection that is up.
import { after, afterEach, before, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { resolve } from 'node:path';

import { micAgainMs } from '@/lib/mic-yield';
import { CONNECT_MS, RECONNECT_DELAYS, engineEvent, getSession, micBlock, onAppState, openRoom, reportRoomState, resetSession, setEngine, setMicWant } from '@/lib/room-session';
import { createSimulatedEngine } from '@/lib/audio-engine';
import type { EngineEvent } from '@/lib/room-session';

register('./mic-engine-hooks.mjs', import.meta.url);
const g = globalThis as unknown as { __os?: string; __appState: (s: string) => void; __newRoom: () => unknown };
const settle = (ms = 5) => new Promise<void>((done) => setTimeout(done, ms));

/** The real engine in a fake room. `refuse`: this many mic starts fail; `token`: what the token service answers next. */
async function enter({ refuse = 0, error = new Error('publishing timed out') as unknown, holdFails = 0 } = {}) {
  const enc = { active: true };
  const w = { refuse, holdFails, asking: 0, starts: 0, joins: 0, mutes: 0, token: async () => 't' };
  const track = {
    isMuted: true,
    sender: {
      getParameters: () => ({ encodings: [enc] }),
      setParameters: async () => {
        if (w.holdFails-- > 0) throw new Error('no');
      },
    },
    mute: async () => void (w.mutes++, (track.isMuted = true)),
    unmute: async () => void (track.isMuted = false),
  };
  let pub: { track: typeof track } | undefined;
  const me = {
    permissions: {}, attributes: {}, getTrackPublication: () => pub, setAttributes: async () => {}, publishData: async () => {},
    setMicrophoneEnabled: async (on: boolean) => {
      if (on) w.starts++;
      // The phone still asks for the permission: LiveKit gives up waiting, without a mic and without an error.
      if (on && w.asking-- > 0) return;
      if (on && w.refuse-- > 0) throw error;
      if (on) pub ??= { track };
      if (pub) track.isMuted = !on;
    },
  };
  const on = new Map<string, ((...a: unknown[]) => void)[]>();
  const r = {
    state: 'Disconnected', remoteParticipants: new Map(), localParticipant: me, prepareConnection: async () => {}, startAudio: async () => {},
    on: (e: string, l: (...a: unknown[]) => void) => (on.set(e, [...(on.get(e) ?? []), l]), r),
    connect: async () => void (w.joins++, (r.state = 'Connected')), disconnect: async () => void (r.state = 'Disconnected'),
  };
  g.__newRoom = () => r;
  const told: EngineEvent[] = [];
  const { createLiveKitEngine } = await import('@/lib/livekit-engine');
  const engine = createLiveKitEngine({ url: 'wss://x', getToken: () => w.token(), attachAudio: false, shareMic: () => () => {}, onEvent: (_r, e) => void told.push(e) });
  return {
    engine, w, r, told, track, enc,
    fire: (e: string) => on.get(e)?.forEach((l) => l()),
    open: () => !!pub && !track.isMuted && enc.active,
    /** The connection closed for good: LiveKit drops my mic with it. */
    drop: () => ((r.state = 'Disconnected'), (pub = undefined)),
    lose: () => void (pub = undefined),
  };
}

describe('mikrofon açık görünüyorsa ses gerçekten gider', () => {
  const timer = globalThis.setInterval;
  const now = Date.now;
  let ticks: (() => void)[] = [];
  before(() => void (globalThis.setInterval = ((f: () => void) => (ticks.push(f), timer(() => {}, 1e6).unref())) as unknown as typeof setInterval));
  after(() => void (globalThis.setInterval = timer));
  beforeEach(() => void (ticks = []));
  afterEach(() => {
    Date.now = now;
    g.__os = 'android';
    g.__appState('active');
  });
  /** The engine's own look, `ms` later. */
  const look = async (ms: number) => {
    Date.now = () => now() + ms;
    ticks.forEach((f) => f());
    await settle();
  };

  test('açılamayan mikrofon kendiliğinden yeniden denenir', async () => {
    const p = await enter({ refuse: 1 });
    p.engine.connect('1');
    await settle();
    p.engine.setPublishing(true);
    await settle();
    assert.equal(p.open(), false);
    await settle(micAgainMs(0) + 50);
    assert.equal(p.open(), true);
    p.engine.disconnect();
  });

  test('izin yoksa boşuna denenmez; arada kapatılan mikrofon açılmaz', async () => {
    const no = await enter({ refuse: 9, error: { name: 'SecurityError', message: 'Permission denied.' } });
    no.engine.connect('1');
    await settle();
    no.engine.setPublishing(true);
    await settle(micAgainMs(0) + 50);
    assert.equal(no.w.starts, 1);
    assert.ok(no.told.some((e) => e.type === 'mic_denied'));
    no.engine.disconnect();
    const p = await enter({ refuse: 1 });
    p.engine.connect('1');
    await settle();
    p.engine.setPublishing(true);
    await settle();
    p.engine.setPublishing(false);
    await settle(micAgainMs(0) + 50);
    assert.equal(p.open(), false);
    p.engine.disconnect();
  });

  test('arka planda denenmez, uygulamaya dönünce açılır', async () => {
    const p = await enter({ refuse: 1 });
    p.engine.connect('1');
    await settle();
    p.engine.setPublishing(true);
    await settle();
    g.__appState('background');
    await settle(micAgainMs(0) + 50);
    assert.equal(p.open(), false);
    g.__appState('active');
    await settle();
    assert.equal(p.open(), true);
    p.engine.disconnect();
  });

  test('telefon kaydı geri vermezse bir daha istenir', async () => {
    const p = await enter();
    p.engine.connect('1');
    await settle();
    p.engine.setPublishing(true);
    await settle();
    p.engine.setPublishing(false);
    g.__appState('background');
    await settle();
    assert.equal(p.enc.active, false);
    g.__appState('active');
    // Both the return to the app and the tap ask for it.
    p.w.holdFails = 2;
    p.engine.setPublishing(true);
    await settle();
    assert.equal(p.open(), false);
    await settle(micAgainMs(0) + 50);
    assert.equal(p.open(), true);
    p.engine.disconnect();
  });

  test('sessizce kaybolan mikrofon birkaç saniyede geri gelir', async () => {
    const p = await enter();
    p.engine.connect('1');
    await settle();
    p.engine.setPublishing(true);
    await settle();
    p.lose();
    await look(0);
    assert.equal(p.open(), false, 'hemen değil');
    await look(5_000);
    assert.equal(p.open(), true);
    p.engine.disconnect();
  });

  test('kapalı görünen mikrofon açık kalmışsa kapatılır, arka planda da', async () => {
    const p = await enter();
    p.engine.connect('1');
    await settle();
    p.engine.setPublishing(true);
    await settle();
    p.engine.setPublishing(false);
    await settle();
    g.__appState('background');
    await settle();
    p.track.isMuted = false;
    await look(0);
    await look(5_000);
    assert.equal(p.track.isMuted, true);
    p.engine.disconnect();
  });

  test('iPhone: bağlantı kopup yeniden kurulunca ilk mikrofon yine uyandırılır', async () => {
    g.__os = 'ios';
    const p = await enter();
    p.engine.connect('1');
    await settle();
    p.engine.setPublishing(true);
    await settle();
    assert.equal(p.w.mutes, 1);
    p.drop();
    p.engine.setPublishing(false);
    p.engine.reconnect();
    await settle();
    p.engine.setPublishing(true);
    await settle();
    assert.equal(p.w.mutes, 2);
    assert.equal(p.open(), true);
    p.engine.disconnect();
  });

  test('iPhone: izin sorusu uzun sürerse açılan ilk mikrofon yine uyandırılır', async () => {
    g.__os = 'ios';
    const p = await enter();
    p.engine.connect('1');
    await settle();
    p.w.asking = 1;
    p.engine.setPublishing(true);
    await settle();
    assert.equal(p.open(), false);
    await look(0);
    await look(5_000);
    assert.equal(p.open(), true);
    assert.equal(p.w.mutes, 1);
    p.engine.disconnect();
  });

  test('bağlantı kuruluyken "yeniden bağlan" oturuma bağlı olduğunu söyler, ikinci kez girilmez', async () => {
    const p = await enter();
    p.engine.connect('1');
    await settle();
    p.told.length = 0;
    assert.equal(p.engine.reconnect(), true);
    await settle();
    assert.deepEqual(p.told.map((e) => e.type), ['connected']);
    assert.equal(p.w.joins, 1);
    p.engine.disconnect();
  });

  test('geç gelen başarısız deneme, kurulmuş bağlantıyı koptu göstermez', async () => {
    const p = await enter();
    let fail = (_e: Error) => {};
    p.w.token = () => new Promise<string>((_ok, no) => (fail = no));
    p.engine.connect('1');
    await settle();
    // The first try's token hangs; a later one gets in.
    p.w.token = async () => 't';
    Date.now = () => now() + 60_000;
    p.engine.reconnect();
    await settle();
    assert.equal(p.r.state, 'Connected');
    p.told.length = 0;
    fail(new Error('timeout'));
    await settle();
    assert.deepEqual(p.told, []);
    p.engine.disconnect();
  });

  test('giriş sürerken yeni deneme ikinci bir giriş başlatmaz', async () => {
    const p = await enter();
    let asked = 0;
    let ok = (_t: string) => {};
    p.w.token = () => (asked++, new Promise<string>((done) => (ok = done)));
    p.engine.connect('1');
    p.engine.reconnect();
    p.engine.reconnect();
    assert.equal(asked, 1);
    ok('t');
    await settle();
    assert.equal(p.w.joins, 1);
    p.engine.disconnect();
  });
});

describe('oturum', () => {
  const sim = () => {
    let tries = 0;
    const e = createSimulatedEngine(() => true);
    setEngine({ ...e, capabilities: { ...e.capabilities, backgroundAudio: true, reportsState: true }, reconnect: () => (tries++, true) });
    return () => tries;
  };
  beforeEach(() => {
    resetSession();
    mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 9_000_000 });
  });
  afterEach(() => mock.timers.reset());
  const talk = () => {
    openRoom('r1', { title: 'Oda', cover: 'c' });
    mock.timers.tick(CONNECT_MS);
    engineEvent('r1', { type: 'connected' });
    reportRoomState('r1', { joined: true, seated: true });
    setMicWant(true);
  };

  test('izni reddedilen mikrofon, düğmesine yeniden basınca bir daha sorulur', () => {
    sim();
    talk();
    engineEvent('r1', { type: 'mic_denied' });
    assert.equal(micBlock(getSession().session), 'permission');
    setMicWant(false);
    setMicWant(true);
    assert.equal(micBlock(getSession().session), null);
  });

  test('ayarlardan izin verip dönünce mikrofon açılır (oda ekranı telefona sorar)', () => {
    const src = readFileSync(resolve(import.meta.dirname, '../src/components/room/room-host.tsx'), 'utf8');
    assert.match(src, /permission === 'denied'[\s\S]*getRecordingPermissionsAsync\(\)[\s\S]*granted[\s\S]*setPermission\(true\)/);
  });

  test('yeniden bağlanırken uygulamaya dönünce sıradaki denemenin süresi beklenmez', () => {
    const tries = sim();
    talk();
    engineEvent('r1', { type: 'lost' });
    onAppState('background');
    RECONNECT_DELAYS.slice(0, 4).forEach((ms) => mock.timers.tick(ms));
    const was = tries();
    onAppState('active');
    assert.equal(tries(), was + 1);
  });
});
