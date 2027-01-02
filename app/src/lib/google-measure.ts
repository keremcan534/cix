// Google ölçümü on this phone: the rules (lib/google-measure-core) with Google Analytics behind them
// (modules/similar-google-measure; Android builds with the Firebase file, everywhere else nothing is offered and nothing
// happens). docs/GOOGLE_OLCUMU.md. Nothing here throws or is waited for.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import * as api from '@/lib/api';
import { bindMeasure, createGoogleMeasure, createRoomMeter } from '@/lib/google-measure-core';
import { myServerId, onAccountChange } from '@/lib/live';
import { liveBuild } from '@/lib/live-flag';
import { getSession, watchSession } from '@/lib/room-session';
import { nativeAllow, nativeLog, nativeReady } from '../../modules/similar-google-measure';

export const googleMeasure = createGoogleMeasure({
  sender: { ready: () => liveBuild() && nativeReady(), allow: nativeAllow, log: nativeLog },
  store: { get: (k) => AsyncStorage.getItem(k), set: (k, v) => AsyncStorage.setItem(k, v) },
  askTopup: api.firstTopup,
  me: myServerId,
  newRef: api.newRef,
});

const meter = createRoomMeter({ allowed: googleMeasure.allowed, note: googleMeasure.note });

/** At launch (app/_layout). */
export function startGoogleMeasure() {
  void googleMeasure.boot().then(() => {
    if (!googleMeasure.offered()) return;
    bindMeasure(googleMeasure.note);
    let allowed = googleMeasure.allowed();
    meter.see(getSession().session);
    watchSession(() => meter.see(getSession().session));
    googleMeasure.onChange(() => {
      const next = googleMeasure.allowed();
      if (next === allowed) return;
      allowed = next;
      if (next) meter.resume(getSession().session);
      else meter.see(null);
    });
    // A payment on the website, or one that was credited while the app was closed: asked about when they are back.
    onAccountChange(() => void googleMeasure.checkTopup());
    AppState.addEventListener('change', (s) => s === 'active' && void googleMeasure.checkTopup());
    void googleMeasure.checkTopup();
  });
}

/** For the two places that ask: whether this build measures at all, and the person's answer. */
export function useGoogleMeasure() {
  const offered = useSyncExternalStore(googleMeasure.onChange, googleMeasure.offered, () => false);
  const allowed = useSyncExternalStore(googleMeasure.onChange, googleMeasure.allowed, () => false);
  return { offered, allowed, setAllowed: (v: boolean) => void googleMeasure.setAllowed(v) };
}
