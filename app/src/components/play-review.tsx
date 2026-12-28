// Asks Google Play for its own "bu uygulamaya puan ver" window (owners, 27 Dec 2026), at a good moment and once per
// phone: the rules are in lib/play-review-core. The window is Google's, drawn over the app by Google Play; it never says
// whether it was shown or what was given, so nothing is told or counted here. Android store builds only: the preview APK
// isn't installed by Google Play, and the App Store has a window of its own.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { usePathname } from 'expo-router';
import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';

import { IS_DEMO } from '@/lib/build';
import { heldCall } from '@/lib/live/call-session';
import { afterGoodVisit, askOnce, calmPath, dayOf, NEW_REVIEW, noteDay, reviewOf, type ReviewState } from '@/lib/play-review-core';
import { getSession, watchSession } from '@/lib/room-session';

export const ASKS_REVIEW = Platform.OS === 'android' && !IS_DEMO;
const KEY = 'similarclub:play-review';

const load = async () => {
  try {
    const v = await AsyncStorage.getItem(KEY);
    try {
      return reviewOf(v ? JSON.parse(v) : null);
    } catch {
      return NEW_REVIEW;
    }
  } catch {
    return null;
  }
};
const save = (s: ReviewState) => AsyncStorage.setItem(KEY, JSON.stringify(s));
// Loaded only when it is about to be asked.
const store = () => import('expo-store-review');

/** Mounted once for the signed-in app (app/_layout); draws nothing. */
export function PlayReview() {
  const pathname = usePathname();
  const where = useRef(pathname);
  useEffect(() => {
    where.current = pathname;
  }, [pathname]);

  useEffect(() => {
    const today = () => void noteDay({ load, save }, dayOf(new Date())).catch(() => {});
    const calm = () => AppState.currentState === 'active' && !getSession().session && !heldCall() && calmPath(where.current);
    today();
    const front = AppState.addEventListener('change', (s) => s === 'active' && today());
    const stop = afterGoodVisit(
      () => getSession().session,
      watchSession,
      () => {
        const door = { load, save, calm, available: async () => (await store()).isAvailableAsync(), open: async () => (await store()).requestReview() };
        void askOnce(door, Date.now()).catch(() => {});
      },
    );
    return () => {
      front.remove();
      stop();
    };
  }, []);

  return null;
}
