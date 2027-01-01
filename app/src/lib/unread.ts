// The Mesajlar tab badge. A blocked person's chat is hidden from the list (and "Tümünü okundu yap" skips it), so
// its unread messages must not count on the badge either: the user could never clear them.

/** Unread direct messages, leaving out conversations with blocked people. */
export const unreadTotal = (conversations: readonly { userId: string; unread: number }[], blocked: ReadonlySet<string>) =>
  conversations.reduce((sum, c) => (blocked.has(c.userId) ? sum : sum + c.unread), 0);

/**
 * Mesajlar's "Aile sohbeti" row (owners, 2 Jan 2027): with unread lines a red "+3" and a kind word, otherwise the
 * family's name. The server counts to 99 at most.
 */
export function familyRow(name: string, unread: number): { badge: string | null; text: string } {
  if (unread <= 0) return { badge: null, text: name };
  const n = Math.min(unread, 99);
  return { badge: `+${n}`, text: `Ailen seni bekliyor · ${n} yeni mesaj` };
}
