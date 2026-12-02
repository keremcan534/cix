// The line being typed in the room's chat. Kept out of the room screen's state, so a typed letter draws only what shows
// the line (components/room/chat-draft: the field, the @ names over it, the send button), not the whole room.
import { useSyncExternalStore } from 'react';

export type Draft = {
  get: () => string;
  set: (next: string | ((d: string) => string)) => void;
  subscribe: (l: () => void) => () => void;
};

export function newDraft(): Draft {
  let text = '';
  const listeners = new Set<() => void>();
  return {
    get: () => text,
    set(next) {
      const to = typeof next === 'function' ? next(text) : next;
      if (to === text) return;
      text = to;
      listeners.forEach((l) => l());
    },
    subscribe(l) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
  };
}

/** Something read from the line; drawn again only when it changes (`read` gives a string, a boolean or null). */
export const useDraft = <T extends string | boolean | null>(draft: Draft, read: (d: string) => T): T =>
  useSyncExternalStore(
    draft.subscribe,
    () => read(draft.get()),
    () => read(''),
  );
