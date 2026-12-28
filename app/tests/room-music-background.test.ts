// Oda müziği arka planda (owners, 19 Dec 2026): with the headset button on ("arka planda da çal") and "Oda sesi" off,
// the music started by itself half a second after the app left the screen and went on after the return, while the
// speaker button said off. The hook itself runs here, over a player that behaves like the phone's (expo-audio pauses
// every player as the app leaves the screen).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register, stripTypeScriptTypes } from 'node:module';
import path from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import * as React from 'react';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, window: globalThis, HTMLIFrameElement: class {} });
// @ts-expect-error: react-dom comes without types here (only this kind of test uses it).
const { createRoot } = await import('react-dom/client');
register('./api-stub-hooks.mjs', import.meta.url);
const { playerVolume } = await import('@/lib/live/music');

const src = fs.readFileSync(path.resolve(import.meta.dirname, '../src/components/room/room-music.tsx'), 'utf8').replace(/\r\n/g, '\n');
const from = src.indexOf('export function useRoomMusicPlayer');
const hookText = stripTypeScriptTypes(src.slice(from, src.indexOf('\ntype Props = {', from))).replace('export function', 'function');

const listeners = new Set<(s: string) => void>();
const AppState = {
  currentState: 'active',
  addEventListener: (_: string, l: (s: string) => void) => (listeners.add(l), { remove: () => listeners.delete(l) }),
};
const Platform = { OS: 'android' };
let player: ReturnType<typeof makePlayer> | null = null;
/** What the phone was last told: the room's own music plays (OutsideCalls tells it from a game's sound). */
let own = false;
function makePlayer() {
  return { playing: false, isLoaded: true, isBuffering: false, currentTime: 0, volume: 1, loop: false, play() { this.playing = true; }, pause() { this.playing = false; }, replace() {}, seekTo: async () => {}, addListener: () => ({ remove() {} }) };
}
const deps = {
  useState: React.useState, useEffect: React.useEffect, useMemo: React.useMemo, useRef: React.useRef, AppState, Platform, playerVolume,
  createAudioPlayer: () => (player = makePlayer()),
  tellOwnMusic: (on: boolean) => void (own = on),
  mixWithVoices() {}, dropPlayer: (p: { pause(): void } | null) => p?.pause(), addBeatSource: () => () => {}, reportLoudness() {},
  roomLevelOf: (m: { volume?: number } | null) => m?.volume ?? 1, FADE_STEPS: 8, FADE_MS: 50, roundOff: () => 0, clockReadIn: () => 10_000_000,
  playingNow: (m: { tracks: unknown[] } | null) => (m ? { track: m.tracks[0], lap: 0, paused: false, position: 5 } : null),
};
const useRoomMusicPlayer = new Function(...Object.keys(deps), `let hearing = null; ${hookText}; return useRoomMusicPlayer;`)(...Object.values(deps));

const music = { tracks: [{ key: 'a', url: 'u', seconds: 100 }], startedAt: 1 };
type P = { enabled: boolean; background: boolean; level?: number };
function Probe({ enabled, background, level }: P) {
  useRoomMusicPlayer(React.useMemo(() => (level === undefined ? music : { ...music, volume: level }), [level]), enabled, 0.6, background);
  return null;
}
let root: { render(node: React.ReactNode): void; unmount(): void };
const show = (p: P) => React.act(async () => root.render(React.createElement(Probe, p)));
/** The app leaves the screen or comes back, and the phone's own pause comes with it; then `ms` go by. */
const go = async (st: 'active' | 'background', ms = 1700) => {
  await React.act(async () => {
    AppState.currentState = st;
    if (st === 'background') player?.pause();
    listeners.forEach((l) => l(st));
  });
  await React.act(() => new Promise<void>((r) => setTimeout(r, ms)));
};

describe('Oda müziği: arka planda çalma ve Oda sesi', () => {
  beforeEach(() => {
    AppState.currentState = 'active';
    listeners.clear();
    player = null;
    const doc = { nodeType: 9, addEventListener() {}, activeElement: null, defaultView: globalThis };
    root = createRoot({ nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument: doc, addEventListener() {}, textContent: '', firstChild: null, lastChild: null } as unknown as Element);
  });

  // Ends the hook's clock timer too (else the file waits for it).
  afterEach(() => React.act(async () => root.unmount()));

  test('Oda sesi kapalıyken kulaklık düğmesi açık olsa da arka planda müzik başlamaz, dönünce de çalmaz', async () => {
    await show({ enabled: true, background: true });
    assert.equal(player?.playing, true);
    await show({ enabled: false, background: true }); // "Oda sesi" off
    assert.equal(player?.playing, false);
    await go('background');
    assert.equal(player?.playing, false, 'arka planda sessiz');
    await go('active', 50);
    assert.equal(player?.playing, false, 'dönünce sessiz');
  });

  test('arka plandayken kapanan müzik (görüşme, oda sesi) yeniden başlamaz', async () => {
    await show({ enabled: true, background: true });
    await go('background', 50);
    await show({ enabled: false, background: true });
    await go('background');
    assert.equal(player?.playing, false);
  });

  test('telefon odanın kendi müziğini bilir: arka planda çalarken de, susunca ve odadan çıkınca değil', async () => {
    await show({ enabled: true, background: true });
    assert.equal(own, true);
    await go('background');
    assert.deepEqual([own, player?.playing], [true, true], 'üstüne gelen arama oyun sanılmaz');
    await show({ enabled: false, background: true }); // a call was answered: the room goes quiet
    assert.equal(own, false);
    await go('active', 50);
    await show({ enabled: true, background: false });
    assert.equal(own, true);
    await go('background');
    assert.deepEqual([own, player?.playing], [false, false], 'kulaklık düğmesi kapalı: arka planda susar');
    await go('active', 50);
    await show({ enabled: true, background: true });
    await React.act(async () => root.render(null));
    assert.equal(own, false);
  });

  test('iPhone’da müzik aynı çubukta daha yüksek çalar, odadaki kısma aynı oranda kısar', async () => {
    Platform.OS = 'ios';
    try {
      await show({ enabled: true, background: false });
      assert.ok(Math.abs(player!.volume - 0.84) < 1e-9, 'Android’de 0,36');
      await show({ enabled: true, background: false, level: 0.35 });
      await React.act(() => new Promise<void>((r) => setTimeout(r, 700)));
      assert.ok(Math.abs(player!.volume - 0.84 * 0.35 ** 2) < 1e-9);
    } finally {
      Platform.OS = 'android';
    }
  });

  test('odadaki müziğin sesi: yavaşça kısılır ve geri açılır, parça durmaz; Oda sesi kapalıyken çalmaz', async () => {
    await show({ enabled: true, background: false });
    const full = player!.volume;
    assert.ok(Math.abs(full - 0.36) < 1e-9, 'bu telefonun sesi');
    const same = player;
    await show({ enabled: true, background: false, level: 0.35 });
    assert.equal(player!.volume, full, 'birden düşmez');
    await React.act(() => new Promise<void>((r) => setTimeout(r, 700)));
    assert.ok(Math.abs(player!.volume - (0.6 * 0.35) ** 2) < 1e-9);
    assert.equal(player, same);
    assert.equal(player!.playing, true);
    await show({ enabled: true, background: false, level: 1 });
    await React.act(() => new Promise<void>((r) => setTimeout(r, 700)));
    assert.ok(Math.abs(player!.volume - full) < 1e-9);
    await show({ enabled: false, background: false, level: 1 });
    assert.equal(player!.playing, false);
    await show({ enabled: false, background: false, level: 0.35 });
    assert.equal(player!.playing, false, 'ses değişince kapalı müzik başlamaz');
  });

  test('Oda sesi açıkken: düğme açıksa arka planda çalar, kapalıysa susar ve dönünce sürer', async () => {
    await show({ enabled: true, background: true });
    await go('background');
    assert.equal(player?.playing, true);
    await go('active', 50);
    await show({ enabled: true, background: false });
    await go('background', 600);
    assert.equal(player?.playing, false);
    await go('active', 50);
    assert.equal(player?.playing, true);
  });
});
