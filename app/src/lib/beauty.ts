// Güzellik ve filtre (docs/GUZELLIK.md): what I chose, kept on this phone only, and sent to my camera's engine
// (modules/similar-beauty). One store for the video call, the room's camera seat and the preview; the panel over it is
// components/beauty/studio. The pure part (the settings, the looks, the ready sets) is lib/beauty-core.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

import { firstState, fromOldLevel, parseState, toEngine, zoomOf, type BeautyState } from '@/lib/beauty-core';
import { hasEngine, setBeauty, setZoom } from '../../modules/similar-beauty';

const KEY = 'similarclub:beauty:v2';
/** The old one-button filter's level (Kapalı, Hafif, Orta, Güçlü). */
const OLD_KEY = 'similarclub:beauty:v1';

// null: nothing chosen on this phone yet; what is on then depends on my profile (firstState).
let chosen: BeautyState | null = null;
let woman = false;
let off = false;
const now = () => chosen ?? firstState(woman);
let shown = now();
const listeners = new Set<() => void>();

const NOTHING = toEngine({ values: {}, look: null, strengths: {} });
/** To the camera: what I chose, or nothing while the staff have it switched off. */
const send = () => {
  const e = off ? NOTHING : toEngine(shown);
  setBeauty(e.values, e.look, e.lookStrength);
  setZoom(off ? 1 : zoomOf(shown));
};
const changed = () => {
  shown = now();
  send();
  listeners.forEach((l) => l());
};

void (async () => {
  const saved = parseState(await AsyncStorage.getItem(KEY).catch(() => null)) ?? fromOldLevel(await AsyncStorage.getItem(OLD_KEY).catch(() => null));
  // A choice made before the saved one was read stays.
  if (saved && !chosen) chosen = saved;
  changed();
})();

export function useBeauty(): BeautyState {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => void listeners.delete(l)),
    () => shown,
    () => shown,
  );
}
export const beautyNow = () => shown;

/** A slide whose end never came (the panel closed or the app left under the finger) is kept this long after its last step. */
export const KEEP_AFTER_MS = 400;
let keeping: ReturnType<typeof setTimeout> | undefined;
const save = () => {
  clearTimeout(keeping);
  void AsyncStorage.setItem(KEY, JSON.stringify(chosen)).catch(() => {});
};
/** A change from the panel: on my camera at once; `keep` false while a finger is still on the slider. */
export function changeBeauty(next: BeautyState, keep = true) {
  chosen = next;
  changed();
  if (keep) return save();
  clearTimeout(keeping);
  keeping = setTimeout(save, KEEP_AFTER_MS);
}

/** Whose phone this is: before a first choice a woman's camera has the light "Doğal" set, everyone else's nothing. */
export function beautyFor(isWoman: boolean) {
  if (isWoman === woman) return;
  woman = isWoman;
  if (!chosen) changed();
}

/** The staff's switch (Canlı ayarlar › Kapalı özellikler › Güzellik ve filtre): off, the camera goes as it is. */
export function switchBeauty(on: boolean) {
  if (off === !on) return;
  off = !on;
  send();
}

/** Whether this phone has the panel (the web and older builds don't): its buttons show only then. */
export const beautyAvailable = () => hasEngine();
