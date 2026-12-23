// Live mode: what my profile's completion (%) counts beyond my basics (`me`), as the server last said it: my extras, my
// album, whether a post of mine on Anlar has a photo, my Ses tanıtımı and my gender check. Ben's pill and my profile's
// card both count from here (lib/me-view myCompletion), so the same account never shows two numbers (owners, 23 Dec
// 2026). Whoever reads or changes one of these writes it here: a read of my profile (Ben, my profile page) and an extras
// or album save in lib/live/profile, my posts in lib/live/moments, my clip in lib/live/voice-intro. Nothing here asks
// the server.
import { useSyncExternalStore } from 'react';

import type { MyFilled } from '@/lib/me-view';

let kept: { owner: string; filled: MyFilled } | null = null;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/**
 * What is known now of the account `owner` (a server id). A change takes it before it asks the server
 * (myFilledOwner), so an answer that comes after a sign-in as someone else is never counted for them. null: nothing
 * was read yet, so the change waits for the first read.
 */
export function putMyFilled(owner: string | null, part: MyFilled) {
  if (!owner) return;
  kept = { owner, filled: kept?.owner === owner ? { ...kept.filled, ...part } : part };
  listeners.forEach((l) => l());
}
export const myFilledOwner = () => kept?.owner ?? null;

/** Null until something of that account was read. */
export const myFilled = (owner: string | null) => (owner && kept?.owner === owner ? kept.filled : null);
export const useMyFilled = (owner: string | null) => useSyncExternalStore(subscribe, () => myFilled(owner), () => myFilled(owner));
