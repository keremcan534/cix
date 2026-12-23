// Live mode (lib/live): my family as Mesajlar's row shows it (owners, 24 Dec 2026: someone in a family has "Aile
// sohbeti" there in place of "Aileni bul"): its name, emblem and how many lines of its chat I haven't read, from the
// same answer the Aile page shows (GET /api/family). Read again each time the screen comes to the front; while it is
// there, a new line in the chat (lib/live/live-line) reads only the unread count again.
import { useIsFocused } from 'expo-router';
import { useEffect, useSyncExternalStore } from 'react';

import * as api from '@/lib/api';
import { liveMode, myServerId } from '@/lib/live';
import { chatUnread, family } from '@/lib/live/family';
import { onLine } from '@/lib/live/live-line';
import { readWhileShown } from '@/lib/live/while-active';

export type MyFamily = { id: string; name: string; emblem: string; color: string; unread: number };
/** `mine` undefined: not read yet; null: I am in no family. `owner`: whose family this is. */
type Snap = { owner: string | null; mine: MyFamily | null | undefined };

const EMPTY: Snap = { owner: null, mine: undefined };
let snap: Snap = EMPTY;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
const put = (next: Snap) => {
  snap = next;
  listeners.forEach((l) => l());
};
const same = (a: MyFamily | null | undefined, b: MyFamily | null) =>
  a === b || (!!a && !!b && a.id === b.id && a.name === b.name && a.emblem === b.emblem && a.color === b.color && a.unread === b.unread);

/** Reads my family again; a read that fails keeps what was there, and one with nothing new redraws nothing. */
export async function refreshMyFamily(): Promise<void> {
  if (!liveMode()) return;
  const id = myServerId() ?? (await api.me()).id;
  // Another account signed in on this phone: the last one's family goes first.
  if (snap.owner !== id) put({ owner: id, mine: undefined });
  const d = await family();
  if (snap.owner !== id) return;
  const mine = d.family && d.myRole ? { id: d.family.id, name: d.family.name, emblem: d.family.emblem, color: d.family.color, unread: d.unread } : null;
  if (!same(snap.mine, mine)) put({ owner: id, mine });
}

/** Reads only how many lines I haven't read; someone no longer in the family (403) reads the family again. */
export async function refreshFamilyUnread(): Promise<void> {
  const before = snap;
  if (!liveMode() || !before.mine) return;
  const unread = await chatUnread().catch((e) => {
    if (e instanceof api.ApiError && e.status === 403) return refreshMyFamily().then(() => null);
    throw e;
  });
  if (unread === null || snap.owner !== before.owner || !snap.mine || snap.mine.id !== before.mine.id || snap.mine.unread === unread) return;
  put({ ...snap, mine: { ...snap.mine, unread } });
}

/** A busy chat's lines in a row ask for the count once in this long. */
export const UNREAD_GAP_MS = 4_000;

/** Reads the count after a new line of my family's chat, once per UNREAD_GAP_MS; returns how to stop. */
export function followFamilyChat(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last = 0;
  const off = onLine((e) => {
    if (e.type !== 'family_chat' || timer) return;
    timer = setTimeout(
      () => {
        timer = undefined;
        last = Date.now();
        void refreshFamilyUnread().catch(() => {});
      },
      Math.max(0, last + UNREAD_GAP_MS - Date.now()),
    );
  });
  return () => {
    off();
    clearTimeout(timer);
  };
}

/** The signed-in account's family as last read: undefined until known, null without one. */
export const myFamilyNow = (): MyFamily | null | undefined => {
  const id = myServerId();
  return id && snap.owner && snap.owner !== id ? undefined : snap.mine;
};

/** My family for the screen in front, read again each time it comes to the front (myFamilyNow). */
export function useMyFamily(): MyFamily | null | undefined {
  const mine = useSyncExternalStore(subscribe, myFamilyNow, myFamilyNow);
  const id = myServerId();
  const focused = useIsFocused();
  useEffect(() => {
    if (!liveMode() || !focused) return;
    const stop = readWhileShown(refreshMyFamily, () => snap.mine !== undefined && snap.owner === myServerId());
    const off = followFamilyChat();
    return () => {
      stop();
      off();
    };
  }, [focused, id]);
  return mine;
}
