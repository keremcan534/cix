// Who is talking in the room right now, by local id ('me' for me). Kept out of the room screen's state: it changes
// several times a second, and each seat follows only its own person (useTalking), so the room isn't drawn again when
// someone starts or stops talking. One per open room (components/room/live-room); the demo's rooms make theirs up.
import { useSyncExternalStore } from 'react';

export type Talkers = {
  has: (uid: string) => boolean;
  /** Who talks now; the same people again tell nobody. */
  set: (ids: ReadonlySet<string>) => void;
  subscribe: (l: () => void) => () => void;
};

/**
 * While `away` (the app in the background; `change` tells when that changes) the rings stay as they were: with a room
 * open the app goes on there, and every seat was drawn again each time someone spoke. The way back shows who talks then.
 */
export function newTalkers(away: () => boolean = () => false, change: (listener: () => void) => () => void = () => () => {}): Talkers {
  let now: ReadonlySet<string> = new Set();
  let next = now;
  let stop: (() => void) | null = null;
  const listeners = new Set<() => void>();
  const show = () => {
    if (away() || (now.size === next.size && [...next].every((u) => now.has(u)))) return;
    now = next;
    listeners.forEach((l) => l());
  };
  return {
    has: (uid) => now.has(uid),
    set(ids) {
      next = ids;
      show();
    },
    subscribe(l) {
      listeners.add(l);
      stop ??= change(show);
      return () => {
        listeners.delete(l);
        if (listeners.size) return;
        stop?.();
        stop = null;
      };
    },
  };
}

const never = () => () => {};
/** Whether this person is talking (none of the room's talkers given: never). */
export function useTalking(talkers: Talkers | undefined, uid: string | null) {
  return useSyncExternalStore(
    talkers?.subscribe ?? never,
    () => !!talkers && !!uid && talkers.has(uid),
    () => false,
  );
}
