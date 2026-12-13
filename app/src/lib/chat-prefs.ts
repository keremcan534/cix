// Mesajlar: sabitlenen ve silinen sohbetler (owners, 13 Dec 2026). The server keeps both per person (GET /api/conversations
// pinnedAt and deletedUpTo); these keep the phone's copy in step with it.
import type { Conversation } from '@/data/mock';

/** `r` without the keys in `keys` (the same object when none was there). */
export function dropKeys<T>(r: Record<string, T>, keys: readonly string[]): Record<string, T> {
  if (!keys.some((k) => k in r)) return r;
  const out = { ...r };
  for (const k of keys) delete out[k];
  return out;
}
export const sameRecord = (a: Record<string, string>, b: Record<string, string>) => Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => a[k] === b[k]);

/**
 * Chats deleted on any of my phones (the server's deletedUpTo: user id → server message id): their lines up to there
 * leave this phone too, and a chat left with none leaves the list. The same array when nothing changes.
 */
export function dropDeleted(list: Conversation[], deletedUpTo: Record<string, number>): Conversation[] {
  let changed = false;
  const out: Conversation[] = [];
  for (const c of list) {
    const upto = deletedUpTo[c.userId];
    if (!upto || !c.messages.some((m) => m.sid !== undefined && m.sid <= upto)) {
      out.push(c);
      continue;
    }
    changed = true;
    const messages = c.messages.filter((m) => m.sid === undefined || m.sid > upto);
    if (messages.length) out.push({ ...c, messages, unread: Math.min(c.unread, messages.filter((m) => !m.fromMe).length) });
  }
  return changed ? out : list;
}
