// Live mode (lib/live): one server answer kept for the screens that show it, read again each time such a screen comes
// to the front (as lib/live/visitors does): one read at a time, a failed read keeps what was there, and another
// account signed in on this phone starts from nothing. Without a server address nothing is read.
import { useIsFocused } from 'expo-router';
import { useEffect, useSyncExternalStore } from 'react';

import { liveMode, myServerId } from '@/lib/live';

export function focusStore<T>(read: () => Promise<T>) {
  // `failedFor`: whose last read failed (cleared when a read starts or one comes back), so a screen with nothing yet
  // can say so with "Tekrar dene" instead of "Yükleniyor…" forever.
  type Snap = { owner: string | null; data: T | null; failedFor: string | null };
  let snap: Snap = { owner: null, data: null, failedFor: null };
  const listeners = new Set<() => void>();
  const subscribe = (l: () => void) => {
    listeners.add(l);
    return () => void listeners.delete(l);
  };
  const put = (data: T | null) => {
    snap = { owner: myServerId(), data, failedFor: null };
    listeners.forEach((l) => l());
  };
  const setFailed = (failedFor: string | null) => {
    if (snap.failedFor === failedFor) return;
    snap = { ...snap, failedFor };
    listeners.forEach((l) => l());
  };
  let reading: Promise<void> | null = null;
  /** Reads it again now; a failure keeps what was there. */
  const refresh = (): Promise<void> => {
    if (!liveMode()) return Promise.resolve();
    reading ??= (async () => {
      setFailed(null);
      let owner = myServerId();
      let data = await read();
      // Asked before the sign-in of a cold start was done: whose answer this is can't be told, so it is read again as
      // mine (dropping it left the screen loading until it was opened again).
      if (owner === null && myServerId()) {
        owner = myServerId();
        data = await read();
      }
      // Signed in as someone else meanwhile: this answer was theirs.
      if (owner === myServerId()) put(data);
    })()
      .catch(() => setFailed(myServerId() ?? ''))
      .finally(() => (reading = null));
    return reading;
  };
  /**
   * Reads it again with a read that starts now or after the one on its way (whose answer may be from before something
   * just changed on the server, e.g. a purchase whose answer just came), never only that one.
   */
  const refreshFresh = (): Promise<void> => (reading ? reading.then(() => refresh()) : refresh());
  /** The answer (null until read, without a server, or while `on` is false), read again when the screen is in front. */
  function useData(on = true): T | null {
    const s = useSyncExternalStore(subscribe, () => snap, () => snap);
    const focused = useIsFocused();
    useEffect(() => {
      if (liveMode() && on && focused) void refresh();
    }, [focused, on]);
    const me = myServerId();
    return !on || (me && s.owner && s.owner !== me) ? null : s.data;
  }
  /** What is held now (null until read, and without a server); shows it without asking the server. */
  function useHeld(): T | null {
    const s = useSyncExternalStore(subscribe, () => snap, () => snap);
    const me = myServerId();
    return me && s.owner === me ? s.data : null;
  }
  /** True when the last read failed and nothing of mine is held: the screen shows its error and "Tekrar dene". */
  function useFailed(on = true): boolean {
    const s = useSyncExternalStore(subscribe, () => snap, () => snap);
    const me = myServerId() ?? '';
    const mine = s.data !== null && (!s.owner || !me || s.owner === me);
    return on && liveMode() && s.failedFor === me && !mine;
  }
  return { useData, useHeld, useFailed, refresh, refreshFresh, put, current: () => (snap.owner === myServerId() ? snap.data : null) };
}
