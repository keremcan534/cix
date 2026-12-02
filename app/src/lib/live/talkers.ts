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

export function newTalkers(): Talkers {
  let now: ReadonlySet<string> = new Set();
  const listeners = new Set<() => void>();
  return {
    has: (uid) => now.has(uid),
    set(ids) {
      if (now.size === ids.size && [...ids].every((u) => now.has(u))) return;
      now = ids;
      listeners.forEach((l) => l());
    },
    subscribe(l) {
      listeners.add(l);
      return () => void listeners.delete(l);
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
