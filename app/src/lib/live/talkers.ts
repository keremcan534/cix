// Who is talking in the room right now, by local id ('me' for me). Kept out of the room screen's state: it changes
// several times a second, and each seat follows only its own person (useTalking), so the room isn't drawn again when
// someone starts or stops talking. One per open room (components/room/live-room); the demo's rooms make theirs up.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

export type Talkers = {
  has: (uid: string) => boolean;
  /** Who talks now; the same people again tell nobody. */
  set: (ids: ReadonlySet<string>) => void;
  subscribe: (l: () => void) => () => void;
};

/** `onChange`: told of each person who starts or stops talking, before the listeners (lib/live/voice-level reportTalking). */
export function newTalkers(onChange?: (uid: string, talking: boolean) => void): Talkers {
  let now: ReadonlySet<string> = new Set();
  const listeners = new Set<() => void>();
  return {
    has: (uid) => now.has(uid),
    set(ids) {
      if (now.size === ids.size && [...ids].every((u) => now.has(u))) return;
      const was = now;
      now = ids;
      if (onChange) {
        for (const u of was) if (!ids.has(u)) onChange(u, false);
        for (const u of ids) if (!was.has(u)) onChange(u, true);
      }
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

/**
 * How long a seat keeps its speaking ring drawn after its person goes quiet (ms). People pause between sentences, and a
 * busy room's speakers start and stop several times a minute each. Within this the ring only fades out and back in on
 * the native side (lib/live/voice-level talkValue): drawing it anew in React was a commit, with new native views and
 * native copies of the whole path to the room's root, at every start and every stop of every speaker.
 */
export const RING_HOLD_MS = 6_000;

/**
 * The rule of useRingShown, apart from React: tells `show` whether the ring is drawn whenever that changes (`shown`
 * says what it is now): drawn as soon as they talk, taken away after `holdMs` of quiet. Returns the way to stop.
 */
export function followRing(talkers: Talkers, uid: string, holdMs: number, shown: () => boolean, show: (v: boolean) => void) {
  let quiet: ReturnType<typeof setTimeout> | null = null;
  const check = () => {
    if (talkers.has(uid)) {
      if (quiet) clearTimeout(quiet);
      quiet = null;
      if (!shown()) show(true);
    } else if (shown() && !quiet) {
      quiet = setTimeout(() => {
        quiet = null;
        if (!talkers.has(uid)) show(false);
      }, holdMs);
    }
  };
  // Another person on this seat: their ring, not the last one's.
  if (shown() !== talkers.has(uid)) show(talkers.has(uid));
  const off = talkers.subscribe(check);
  return () => {
    off();
    if (quiet) clearTimeout(quiet);
  };
}

/**
 * Whether a seat draws this person's speaking ring: from when they start talking until they have been quiet for
 * `holdMs`. Whether it shows meanwhile is talkValue's (their talking now, faded natively). The seat is drawn again only
 * when this changes, not at each start and stop.
 */
export function useRingShown(talkers: Talkers | undefined, uid: string | null, holdMs = RING_HOLD_MS) {
  const [shown, setShown] = useState(() => !!talkers && !!uid && talkers.has(uid));
  const shownNow = useRef(shown);
  useEffect(() => {
    const show = (v: boolean) => {
      shownNow.current = v;
      setShown(v);
    };
    if (!talkers || !uid) {
      show(false);
      return;
    }
    return followRing(talkers, uid, holdMs, () => shownNow.current, show);
  }, [talkers, uid, holdMs]);
  return shown;
}
