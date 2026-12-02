// The game table's few sounds (assets/sfx: Kenney's CC0 recordings, docs/VARLIK_KAYNAKLARI.md). They mix with the room:
// its voices and music are never paused or turned down. "Masa sesi" in the table's menu switches them off on this phone.
// A nicety like haptics: a device or browser that can't play one must never break a move.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { useSyncExternalStore } from 'react';

import { mixWithVoices } from '@/lib/audio-mode';

const SRC = {
  tap: require('../../assets/sfx/tap.wav'),
  card: require('../../assets/sfx/card.wav'),
  tile: require('../../assets/sfx/move.wav'),
  turn: require('../../assets/sfx/turn.wav'),
  tick: require('../../assets/sfx/tick.wav'),
  win: require('../../assets/sfx/win.wav'),
} as const;
export type TableSound = keyof typeof SRC;
const GAIN: Record<TableSound, number> = { tap: 0.25, card: 0.45, tile: 0.4, turn: 0.4, tick: 0.25, win: 0.5 };

const KEY = 'table-sound-off';
let on = true;
const listeners = new Set<() => void>();
void AsyncStorage.getItem(KEY).then(
  (v) => {
    if (v !== '1') return;
    on = false;
    listeners.forEach((l) => l());
  },
  () => {},
);
export function setTableSound(next: boolean) {
  on = next;
  listeners.forEach((l) => l());
  void (next ? AsyncStorage.removeItem(KEY) : AsyncStorage.setItem(KEY, '1')).catch(() => {});
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const useTableSound = () => useSyncExternalStore(subscribe, () => on, () => on);

/** Two players each: a card can follow another before the first has ended. */
const players = new Map<TableSound, { list: AudioPlayer[]; next: number }>();
let mode = false;
export function playTable(name: TableSound) {
  if (!on) return;
  try {
    if (!mode) {
      mode = true;
      mixWithVoices();
    }
    let e = players.get(name);
    if (!e) players.set(name, (e = { list: [], next: 0 }));
    const p = (e.list[e.next] ??= createAudioPlayer(SRC[name]));
    e.next = (e.next + 1) % 2;
    p.volume = GAIN[name];
    void p.seekTo(0).catch(() => {});
    p.play();
  } catch {
    // No sound here: the game goes on without it.
  }
}
