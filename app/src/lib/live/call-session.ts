// The 1v1 call this phone is in (started or answered here), held outside its screen: going back from /arama makes the
// call small (components/call-mini) instead of hanging up, so the person can go on using the app. Another phone signed
// in to the same account sees the call ring but never joins its voice, as before.
import { useSyncExternalStore } from 'react';

/** `id`: the call; `peer`: the other person's id on this phone. */
export type CallSession = { id: number; peer: string };
let mine: CallSession | null = null;
const listeners = new Set<() => void>();
const set = (s: CallSession | null) => {
  mine = s;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
/** This phone started or answered the call. */
export const holdCall = (s: CallSession) => mine?.id !== s.id && set(s);
/** Done with it: ended and its end shown, or signed out. */
export const releaseCall = (id: number) => mine?.id === id && set(null);
export const heldCall = () => mine;
export const useHeldCall = () => useSyncExternalStore(subscribe, () => mine, () => mine);
