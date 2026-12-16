// The Mesajlar list's rows: my chats without blocked people, through the chosen chip, pinned chats on top. Pure, so
// the screen can keep the same array while nothing it shows changed (a room's events redraw the screen many times a
// second; a new array each time redrew every row of the list, and on Android the list jumped while being scrolled).
import type { Conversation } from '@/data/mock';

export type ChatFilter = 'all' | 'intimacy' | 'online' | 'today';

export type ChatListLookups = {
  /** The heart points between us (Sıcaklık sorts by them). */
  heartPoints: (userId: string) => number;
  /** Whether the person is online now (Çevrimiçi). */
  online: (userId: string) => boolean;
  /** Whether the chat's newest line is from today (Bugün). */
  today: (conv: Conversation) => boolean;
};

/** My chats with nobody I blocked. Hands back `conversations` itself when nobody is left out. */
export function visibleChats(conversations: Conversation[], blocked: ReadonlySet<string>): Conversation[] {
  return conversations.some((c) => blocked.has(c.userId)) ? conversations.filter((c) => !blocked.has(c.userId)) : conversations;
}

/** The rows of the list: the chip's choice, then pinned chats first (the newest pin first; Sıcaklık keeps its order). */
export function chatListRows(visible: Conversation[], filter: ChatFilter, pins: Readonly<Record<string, string>>, on: ChatListLookups): Conversation[] {
  let rows = visible;
  if (filter === 'intimacy') rows = [...visible].sort((a, b) => on.heartPoints(b.userId) - on.heartPoints(a.userId));
  else if (filter === 'online') rows = visible.filter((c) => on.online(c.userId));
  else if (filter === 'today') rows = visible.filter((c) => on.today(c));
  if (filter !== 'intimacy' && Object.keys(pins).length) rows = [...rows].sort((a, b) => (pins[b.userId] ?? '').localeCompare(pins[a.userId] ?? ''));
  return rows;
}
