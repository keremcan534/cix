// The game table's few sounds (assets/sfx: Kenney's CC0 recordings, docs/VARLIK_KAYNAKLARI.md). They mix with the room:
// its voices and music are never paused or turned down. "Masa sesi" in the table's menu switches them off on this phone; Ludo and Fiske have two bars at
// their boards instead, for its music and its sounds.
// A nicety like haptics: a device or browser that can't play one must never break a move.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { UNWATCHED, mixWithVoices } from '@/lib/audio-mode';
import { dropPlayer } from '@/lib/drop-player';

const SRC = {
  tap: require('../../assets/sfx/tap.wav'),
  card: require('../../assets/sfx/card.wav'),
  tile: require('../../assets/sfx/move.wav'),
  turn: require('../../assets/sfx/turn.wav'),
  tick: require('../../assets/sfx/tick.wav'),
  win: require('../../assets/sfx/win.wav'),
  dice: require('../../assets/sfx/dice.wav'),
  capture: require('../../assets/sfx/capture.wav'),
  launch: require('../../assets/sfx/launch.wav'),
  // Fiske: the finger on the striker, two discs, a disc on the edge, one falling into a pocket.
  flick: require('../../assets/sfx/fiske-vur.wav'),
  clack: require('../../assets/sfx/fiske-tik.wav'),
  edge: require('../../assets/sfx/fiske-kenar.wav'),
  pocket: require('../../assets/sfx/fiske-delik.wav'),
} as const;
/** Players of each sound: a disc hits the next one before the last hit has died away. */
const VOICES: Partial<Record<TableSound, number>> = { clack: 5, edge: 3, pocket: 3 };
export type TableSound = keyof typeof SRC;
/** The bar's place at which a sound is as loud as recorded here. */
const FULL = 0.8;
const GAIN: Record<TableSound, number> = { tap: 0.25, card: 0.45, tile: 0.4, turn: 0.4, tick: 0.25, win: 0.5, dice: 0.5, capture: 0.5, launch: 0.4, flick: 0.35, clack: 0.4, edge: 0.3, pocket: 0.36 };

const KEY = 'table-sound-off';
const LEVELS_KEY = 'table-levels';
/** 0–1, as the bars at Ludo's and Fiske's boards set them: how loud its music and the game's sounds are on this phone. */
export type Levels = { music: number; game: number };
let on = true;
let levels: Levels = { music: 0.5, game: 0.8 };
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());
const level = (v: unknown, or: number) => (typeof v === 'number' && v >= 0 && v <= 1 ? v : or);
void Promise.all([AsyncStorage.getItem(KEY), AsyncStorage.getItem(LEVELS_KEY)]).then(
  ([off, kept]) => {
    if (off !== '1' && !kept) return;
    on = off !== '1';
    if (kept) {
      const v = JSON.parse(kept) as Partial<Levels> | null;
      levels = { music: level(v?.music, levels.music), game: level(v?.game, levels.game) };
    }
    tell();
  },
).catch(() => {});
export function setTableSound(next: boolean) {
  on = next;
  tell();
  void (next ? AsyncStorage.removeItem(KEY) : AsyncStorage.setItem(KEY, '1')).catch(() => {});
}
/** Heard at once, while the finger is still on the bar; `keep` once it lifts. The game's sounds at 0 are "Masa sesi" off. */
export function setTableLevel(which: keyof Levels, v: number, keep: boolean) {
  // Off keeps the last level, so the other games' switch brings the sounds back as loud as they were.
  if (which === 'music' || v > 0) levels = { ...levels, [which]: v };
  if (which === 'game') on = v > 0;
  tell();
  if (!keep) return;
  void AsyncStorage.setItem(LEVELS_KEY, JSON.stringify(levels)).catch(() => {});
  if (which === 'game') setTableSound(on);
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const useTableSound = () => useSyncExternalStore(subscribe, () => on, () => on);
export function useTableLevel(which: keyof Levels) {
  const now = () => (which === 'game' && !on ? 0 : levels[which]);
  return useSyncExternalStore(subscribe, now, now);
}

/** The ear hears loudness, not amplitude: squared, half way on the bar sounds about half as loud. */
const heard = (v: number) => v * v;
/** At the top of its bar; it starts half way, low enough to talk over. */
const MUSIC_GAIN = 0.6;
const MUSIC = { ludo: require('../../assets/sfx/ludo-muzik.m4a'), fiske: require('../../assets/sfx/fiske-muzik.m4a') } as const;
/** The music of `game`, round and round while it is given and the app is on the screen; it ends with the table that asked for it. */
export function useTableMusic(game: keyof typeof MUSIC | null) {
  const music = useTableLevel('music');
  const [front, setFront] = useState(AppState.currentState !== 'background');
  const player = useRef<AudioPlayer | null>(null);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setFront(s !== 'background'));
    return () => sub.remove();
  }, []);
  const going = front && music > 0 ? game : null;
  useEffect(() => {
    if (!going) return;
    let p: AudioPlayer | null = null;
    try {
      ready();
      p = createAudioPlayer(MUSIC[going], UNWATCHED);
      p.loop = true;
      p.volume = 0;
      p.play();
      player.current = p;
    } catch {
      // No music here: the game goes on without it.
    }
    return () => {
      player.current = null;
      dropPlayer(p);
    };
  }, [going]);
  useEffect(() => {
    try {
      if (player.current) player.current.volume = heard(music) * MUSIC_GAIN;
    } catch {
      // Already gone.
    }
  }, [music, going]);
}

let mode = false;
function ready() {
  if (mode) return;
  mode = true;
  mixWithVoices();
}
/** Two players each, or VOICES: a card can follow another before the first has ended. */
const players = new Map<TableSound, { list: AudioPlayer[]; next: number }>();
/** The game is over, or nobody moved for this long: its players (up to 31, each a media player of the phone) are let go. */
export const TABLE_QUIET_MS = 60_000;
let quiet: ReturnType<typeof setTimeout> | undefined;
function letGo() {
  clearTimeout(quiet);
  for (const e of players.values()) e.list.forEach(dropPlayer);
  players.clear();
}
/** `part` (0–1): how much of its loudness, for a soft hit. */
export function playTable(name: TableSound, part = 1) {
  // The table left open behind another app or a locked screen makes no sound, as its music doesn't.
  if (!on || AppState.currentState === 'background') return;
  try {
    ready();
    let e = players.get(name);
    if (!e) players.set(name, (e = { list: [], next: 0 }));
    const p = (e.list[e.next] ??= createAudioPlayer(SRC[name], UNWATCHED));
    e.next = (e.next + 1) % (VOICES[name] ?? 2);
    p.volume = Math.min(1, GAIN[name] * heard(levels.game / FULL) * (0.12 + 0.88 * part));
    void p.seekTo(0).catch(() => {});
    p.play();
    clearTimeout(quiet);
    quiet = setTimeout(letGo, TABLE_QUIET_MS);
  } catch {
    // No sound here: the game goes on without it.
  }
}
