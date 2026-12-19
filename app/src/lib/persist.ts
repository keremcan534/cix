// Saves the demo account's state on the device so a restart doesn't wipe coins, purchases and settings.
// One JSON blob under a versioned key; bump the version when the shape changes incompatibly.
// Prototype only: in production the server is the source of truth and this would be a cache.
import AsyncStorage from '@react-native-async-storage/async-storage';

import { fitSave } from '@/lib/save-fit';

const KEY = 'similarclub:state:v1';

/** The read started at launch (preloadState), until it is used. */
let early: Promise<unknown> | null = null;

/** Starts reading the save now, so it isn't waited for after the fonts. */
export function preloadState() {
  early ??= readState();
}

/**
 * Writes what still waits and answers once it is on the disk. Before the store reads its save: the screens can be built
 * again in a running app (Android closed the window and a tap on a notification opens it), and the older save would
 * take the last seconds' changes back.
 */
export async function settleSave() {
  flushState();
  await writing;
}

/** The saved state: the read started at launch the first time, a new read after that (or once a save was written). */
export function loadState<T>(): Promise<T | null> {
  const got = early ?? readState();
  early = null;
  return got as Promise<T | null>;
}

async function readState(): Promise<unknown> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    console.warn('[kayıt] okunamadı', e);
    return null;
  }
}

/** A change waits this long for the next one, */
export const SAVE_DELAY_MS = 3_000;
/** but a run of changes is written this often at least. */
export const SAVE_MAX_MS = 10_000;

let timer: ReturnType<typeof setTimeout> | undefined;
/** The last write, done or failed. */
let writing: Promise<unknown> = Promise.resolve();
/** The newest state not written yet, and when the first change not written came. */
let waiting: { build: () => unknown; since: number; done: (() => void)[] } | null = null;

const riders = new Set<() => () => void>();
/**
 * A note kept beside the save that must never be ahead of it on the disk (lib/live/messages: which messages are in).
 * `take` runs with each state handed in and returns what to write once that state is on the disk; a save that fails or
 * never happens writes no note.
 */
export function rideSave(take: () => () => void) {
  riders.add(take);
  return () => void riders.delete(take);
}

function drop() {
  clearTimeout(timer);
  waiting = null;
}

/** Writes what waits now; nothing when all of it is written. */
export function flushState() {
  const now = waiting;
  drop();
  if (!now) return;
  early = null;
  writing = AsyncStorage.setItem(KEY, fitSave(now.build())).then(() => now.done.forEach((f) => f())).catch((e) => console.warn('[kayıt] yazılamadı', e));
}

/**
 * Debounced: many state changes in a burst (a gift combo) become one write. Kept small enough to be read back
 * (lib/save-fit: a too-big save cuts its chats down; Android can't read a value above about 2 MB).
 */
export function saveState(build: () => unknown) {
  waiting = { build, since: waiting?.since ?? Date.now(), done: [...riders].map((take) => take()) };
  clearTimeout(timer);
  timer = setTimeout(flushState, Math.max(0, Math.min(SAVE_DELAY_MS, waiting.since + SAVE_MAX_MS - Date.now())));
}

/** Writes at once when the app leaves the screen: there its timers stop, and it may be closed without a word. */
export function saveWhenLeaving(app: { addEventListener: (type: 'change', f: (state: string) => void) => { remove: () => void } }) {
  const sub = app.addEventListener('change', (state) => state !== 'active' && flushState());
  return () => sub.remove();
}

export async function clearState() {
  drop();
  early = null;
  try {
    await AsyncStorage.removeItem(KEY);
  } catch {}
}

/** Türkiye's calendar day (UTC+3 all year), YYYY-MM-DD: Görevler's daily tasks start over at 00:00 Türkiye (owners, 26 Nov 2026). */
export const trDay = (at = Date.now()) => new Date(at + 3 * 3_600_000).toISOString().slice(0, 10);

/** Local calendar day, used to reset daily counters (check-in, spend limit) after a restart. */
export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};
