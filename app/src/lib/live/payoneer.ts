// Payoneer in live mode (server/api payoneer.mjs): whether it is offered, my link's state, making the link (Payoneer's
// registration page, opened in the phone's browser) and asking again when the person comes back from it. Para çek and
// Gelir's agency card read the same store; GET /api/wallet/withdrawals carries the same state and hands it over here
// (lib/live/withdraw). Without a server address nothing is read and Payoneer stays hidden.
import { useIsFocused } from 'expo-router';
import { useEffect, useSyncExternalStore } from 'react';
import { AppState, Linking } from 'react-native';

import * as api from '@/lib/api';
import { liveMode, myServerId, onAccountChange } from '@/lib/live';
import { PAYONEER_OFF, parseLinkAnswer, parsePayoneer, samePayoneer, type PayoneerState } from '@/lib/payoneer-rules';

export type PayoneerView = PayoneerState & { loaded: boolean };

const EMPTY: PayoneerView = { ...PAYONEER_OFF, loaded: false };
let state = EMPTY;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
// Reads in the order they were started: an answer that left before a newer one arrived doesn't undo it.
let started = 0;
let applied = 0;
/** Payoneer's page was opened from this phone: the next return to the app asks Payoneer (refresh), not only the server. */
let pageOpened = false;

function apply(at: number, owner: string | null, next: PayoneerState) {
  // Signed in as someone else meanwhile, or a newer answer is already shown.
  if (owner !== myServerId() || at < applied) return;
  applied = at;
  if (state.loaded && samePayoneer(state, next)) return;
  state = { ...next, loaded: true };
  listeners.forEach((l) => l());
}

// Another account on this phone (or none) starts from nothing: never the last one's link.
onAccountChange(() => {
  started = 0;
  applied = 0;
  pageOpened = false;
  state = EMPTY;
  listeners.forEach((l) => l());
});

/** A read of the state elsewhere starts (GET /api/wallet/withdrawals, lib/live/withdraw): its place in the order. */
export const payoneerReadStarts = () => ++started;
/** The state as that read brought it (the caller checked it is still the same account's), in the order of the reads. */
export function notePayoneer(at: number, next: PayoneerState) {
  apply(at, myServerId(), next);
}

/** Whether Payoneer is offered and my link's state. An older server (404) has no Payoneer: hidden. */
export async function loadPayoneer(): Promise<PayoneerState> {
  const owner = myServerId();
  const at = ++started;
  let next: PayoneerState;
  try {
    next = parsePayoneer(await api.apiRequest<unknown>('GET', '/api/payoneer'));
  } catch (e) {
    if (!(e instanceof api.ApiError && e.status === 404)) throw e;
    next = PAYONEER_OFF;
  }
  apply(at, owner, next);
  return next;
}

/** Asks the server to ask Payoneer about a link that waits (the server asks at most every 20 s), then shows its answer. */
export async function refreshPayoneer(): Promise<PayoneerState> {
  const owner = myServerId();
  const at = ++started;
  const next = parsePayoneer(await api.apiRequest<unknown>('POST', '/api/payoneer/refresh'));
  apply(at, owner, next);
  return next;
}

/**
 * Makes my link and opens Payoneer's page in the phone's browser. `existing`: "Payoneer hesabım var" (connect an
 * account I already have) instead of opening a new one. The server's Turkish refusal reaches the caller as the error.
 */
export async function linkPayoneer(existing: boolean): Promise<void> {
  const owner = myServerId();
  const at = ++started;
  const r = parseLinkAnswer(await api.apiRequest<unknown>('POST', '/api/payoneer/link', { existing }));
  if (r.payee && owner === myServerId()) apply(at, owner, { on: true, sandbox: state.sandbox, payee: r.payee });
  if (!r.url) throw new Error('Payoneer sayfası alınamadı. Biraz sonra tekrar dene.');
  pageOpened = true;
  await Linking.openURL(r.url).catch(() => {
    throw new Error('Payoneer sayfası açılamadı. Telefonunda bir tarayıcı olduğunu kontrol et.');
  });
}

/** Back in the app (from Payoneer's page, or any other app): a link that waits is asked about, else the state is read. */
const back = () => {
  const waiting = pageOpened || state.payee?.status === 'pending';
  pageOpened = false;
  return waiting ? refreshPayoneer() : loadPayoneer();
};

/**
 * Payoneer's state, read when a screen that shows it comes to the front and again each time the app comes back from
 * the background (the person returns from Payoneer's page there).
 */
export function usePayoneer(): PayoneerView {
  const s = useSyncExternalStore(subscribe, () => state, () => state);
  const focused = useIsFocused();
  useEffect(() => {
    if (!liveMode() || !focused) return;
    void loadPayoneer().catch(() => {});
    let away = AppState.currentState === 'background';
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background') away = true;
      else if (next === 'active' && away) {
        away = false;
        void back().catch(() => {});
      }
    });
    return () => sub.remove();
  }, [focused]);
  return s;
}
