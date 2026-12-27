// Reklam ölçümü on this phone: the rules (lib/ad-measure-core) with TikTok's SDK behind them (modules/similar-ad-measure,
// Android store builds that have the key; everywhere else nothing is offered and nothing happens). docs/REKLAM_OLCUMU.md.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

import { createAdMeasure } from '@/lib/ad-measure-core';
import { liveBuild } from '@/lib/live-flag';
import { nativeFreshInstall, nativeReady, nativeRegistration, nativeStart, nativeStop } from '../../modules/similar-ad-measure';

export const adMeasure = createAdMeasure({
  sender: { ready: () => liveBuild() && nativeReady(), freshInstall: nativeFreshInstall, start: nativeStart, registration: nativeRegistration, stop: nativeStop },
  store: { get: (k) => AsyncStorage.getItem(k), set: (k, v) => AsyncStorage.setItem(k, v) },
});

/** For the two places that ask: whether this build measures at all, and the person's answer. */
export function useAdMeasure() {
  const offered = useSyncExternalStore(adMeasure.onChange, adMeasure.offered, () => false);
  const allowed = useSyncExternalStore(adMeasure.onChange, adMeasure.allowed, () => false);
  return { offered, allowed, setAllowed: (v: boolean) => void adMeasure.setAllowed(v) };
}
