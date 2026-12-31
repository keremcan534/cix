// Görüntü kalitesi: the person's own choice for their camera in video calls, kept on this phone only (720p until they
// choose; owners, 1 Jan 2027). lib/call-media follows it, in a running call too. What each quality is: call-quality-core.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

import { parseQuality, qualityNow, type CallQuality } from '@/lib/call-quality-core';

const KEY = 'similarclub:callQuality:v1';
/** `low`: Düşük veri modu is on. `noHd`: 1080p was tried and this phone's camera opened smaller. */
type State = { chosen: CallQuality; low: boolean; noHd: boolean };
let state: State = { chosen: 'std', low: false, noHd: false };
let touched = false;
const listeners = new Set<() => void>();
const patch = (p: Partial<State>) => {
  state = { ...state, ...p };
  listeners.forEach((l) => l());
};

void AsyncStorage.getItem(KEY)
  .then((raw) => void (!touched && patch({ chosen: parseQuality(raw) })))
  .catch(() => {});

export const onCallQuality = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const callQualityState = () => state;
export const useCallQuality = () => useSyncExternalStore(onCallQuality, callQualityState, callQualityState);
/** What my camera opens at now. */
export const cameraQuality = (): CallQuality => (state.noHd ? 'std' : qualityNow(state.chosen, state.low));

export function chooseCallQuality(chosen: CallQuality) {
  touched = true;
  // A new choice gives the camera another try.
  patch({ chosen, noHd: false });
  void AsyncStorage.setItem(KEY, chosen).catch(() => {});
}
/** Ayarlar › Düşük veri modu. */
export const limitCallQuality = (low: boolean) => void (low !== state.low && patch({ low }));
export const hdRefused = () => patch({ noHd: true });
