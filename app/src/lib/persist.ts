// Saves the demo account's state on the device so a restart doesn't wipe coins, purchases and settings.
// One JSON blob under a versioned key; bump the version when the shape changes incompatibly.
// Prototype only: in production the server is the source of truth and this would be a cache.
import AsyncStorage from '@react-native-async-storage/async-storage';

import { fitSave } from '@/lib/save-fit';

const KEY = 'similarclub:state:v1';

export async function loadState<T>(): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch (e) {
    console.warn('[kayıt] okunamadı', e);
    return null;
  }
}

let timer: ReturnType<typeof setTimeout> | undefined;
/**
 * Debounced: many state changes in a burst (a gift combo) become one write. Kept small enough to be read back
 * (lib/save-fit: a too-big save cuts its chats down; Android can't read a value above about 2 MB).
 */
export function saveState(build: () => unknown, delayMs = 800) {
  clearTimeout(timer);
  timer = setTimeout(() => {
    AsyncStorage.setItem(KEY, fitSave(build())).catch((e) => console.warn('[kayıt] yazılamadı', e));
  }, delayMs);
}

export async function clearState() {
  clearTimeout(timer);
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
