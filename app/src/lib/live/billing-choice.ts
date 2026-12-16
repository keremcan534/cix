// Jeton Yükle's "Kredi kartı ile satın al" (app/cuzdan.tsx): the web store's card payment, opened in the browser
// already signed in, next to Google Play. Allowed in the Play version only through Google Play's billing choice
// program (Türkiye from 31 Dec 2026; docs/WEB_MAGAZA.md §Uygulamadan): the app must be enrolled in Play Console with
// the developer-rendered choice screen, Play must say the link is allowed for this person, Google's information screen
// comes first, and every order the link leads to is reported to Google with Play's token (the server does that,
// web-store-google.mjs). So it shows only when all of these hold:
//   - the server offers it (the panel's switch "Uygulamada kredi kartı", off by default; GET /api/wallet/card-store),
//   - this is the Android app with Google Play, and Play allows the link out (lib/live/play-store playChoice).
// The address is never in the app: the server gives a one-time link (10 minutes) that signs the browser in once.
// iPhone: never (the App Store has no such program in Türkiye).
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import * as api from '@/lib/api';
import { liveMode, message } from '@/lib/live';
import { cardStoreOf, type CardStore } from '@/lib/card-choice';
import { playChoice, playLinkOut, playLinkToken } from '@/lib/live/play-store';

/** What a tap ends in, for the screen: opened, closed by the person (nothing to say), or a sentence to show. */
export type CardOutcome = { kind: 'opened' } | { kind: 'closed' } | { kind: 'failed'; message: string };

let state: CardStore = { on: false, playImage: null };
const listeners = new Set<() => void>();
const set = (next: CardStore) => {
  if (next.on === state.on && next.playImage === state.playImage) return;
  state = next;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const useCardStore = () => useSyncExternalStore(subscribe, () => state, () => state);

let reading: Promise<void> | null = null;
/** Asks the server and Play again (when Jeton Yükle opens). Off on any doubt. */
export function refreshCardStore(): Promise<void> {
  const android = Platform.OS === 'android';
  if (!liveMode() || !android) return Promise.resolve(set(cardStoreOf(false, android, null)));
  reading ??= (async () => {
    const server = await api.cardStoreOn().catch(() => false);
    // Play's program is switched on only once the server offers the option.
    set(cardStoreOf(server, android, server ? await playChoice().catch(() => null) : null));
  })().finally(() => (reading = null));
  return reading;
}

let opening = false;
/** The tap: Play's token and information screen, the server's one-time link, opened through Play. */
export async function openCardStore(): Promise<CardOutcome> {
  if (!state.on || opening) return { kind: 'closed' };
  opening = true;
  try {
    const token = await playLinkToken();
    if (!token) return { kind: 'closed' };
    const link = await api.cardStoreLink(token);
    return (await playLinkOut(token, link.url)) ? { kind: 'opened' } : { kind: 'failed', message: 'Ödeme sayfası açılamadı. Biraz sonra tekrar dene.' };
  } catch (e) {
    // The server turned it off meanwhile: the option goes away.
    if (e instanceof api.ApiError && e.status === 403) set({ on: false, playImage: null });
    return { kind: 'failed', message: message(e) };
  } finally {
    opening = false;
  }
}
