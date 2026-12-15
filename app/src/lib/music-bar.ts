// The room's music bar on this phone (components/room/music-float): where it was left (dragged over the room), whether
// it is small (a pill: play/pause and ×) and whether the room's music goes on playing here while the app is in the
// background. Kept on this phone for every room, like the chat's size (lib/room-chat-size).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

export type MusicBarPrefs = {
  /** The pill instead of the whole bar. */
  mini: boolean;
  /** The music keeps playing here while the app is in the background. */
  background: boolean;
  /** Where its top left corner was left (room px); null: in its first place, under the room's header. */
  at: { x: number; y: number } | null;
};
export const MUSIC_BAR_DEFAULT: MusicBarPrefs = { mini: false, background: false, at: null };
const KEY = 'similarclub:musicBar:v1';

/** Whatever was stored → prefs (junk → the defaults, field by field). */
export function parseMusicBar(raw: unknown): MusicBarPrefs {
  if (!raw || typeof raw !== 'object') return MUSIC_BAR_DEFAULT;
  const o = raw as Record<string, unknown>;
  const at = o.at as Record<string, unknown> | null | undefined;
  const ok = (n: unknown) => typeof n === 'number' && Number.isFinite(n);
  return {
    mini: o.mini === true,
    background: o.background === true,
    at: at && typeof at === 'object' && ok(at.x) && ok(at.y) ? { x: at.x as number, y: at.y as number } : null,
  };
}

/** The area the bar may be in (room px): its top left corner stays within left..right and top..bottom. */
export type BarArea = { left: number; right: number; top: number; bottom: number };
/**
 * The area for a bar `w` × `h` in a window `winW` wide: 8 px inside the sides, from the safe area's top to just above
 * the room's controls (`floor`: the y where they start). An area too small for the bar keeps it at its top left.
 */
export function barArea(winW: number, safeTop: number, floor: number, w: number, h: number): BarArea {
  const left = 8;
  const top = safeTop + 4;
  return { left, right: Math.max(left, winW - 8 - w), top, bottom: Math.max(top, floor - 4 - h) };
}
/** A point kept inside the area. */
export const clampBar = (p: { x: number; y: number }, a: BarArea) => ({
  x: Math.min(Math.max(p.x, a.left), a.right),
  y: Math.min(Math.max(p.y, a.top), a.bottom),
});

let prefs = MUSIC_BAR_DEFAULT;
let loaded = false;
const listeners = new Set<() => void>();
/** Read from the phone once, on first use. */
export function loadMusicBar() {
  if (loaded) return;
  loaded = true;
  AsyncStorage.getItem(KEY)
    .then((raw) => {
      if (raw === null) return;
      // A change made before the read came back wins.
      if (prefs === MUSIC_BAR_DEFAULT) prefs = parseMusicBar(JSON.parse(raw));
      listeners.forEach((l) => l());
    })
    .catch(() => {});
}

export function setMusicBar(patch: Partial<MusicBarPrefs>) {
  prefs = { ...prefs, ...patch };
  listeners.forEach((l) => l());
  AsyncStorage.setItem(KEY, JSON.stringify(prefs)).catch(() => {});
}
export const musicBarNow = () => prefs;
export function useMusicBar() {
  loadMusicBar();
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => prefs,
    () => MUSIC_BAR_DEFAULT,
  );
}
