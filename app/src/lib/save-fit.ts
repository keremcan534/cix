// The device save (lib/persist) is one value; Android's storage can't read a value back above about 2 MB (and
// the whole store stops at 6 MB), and a value that can't be read starts the app signed out with every setting
// gone. So the save is kept well under that: when it is too big, the chats in it are cut down (live chats are on
// the server: a chat left out comes back with the list, and its older messages as it is scrolled up). Pure, so the tests can run it.

/** The save's largest size in characters (a Turkish letter is 2 bytes, so this stays far under 2 MB). */
export const SAVE_LIMIT = 600_000;
/** Messages kept per chat when the save is too big. */
export const FIT_MESSAGES = 30;

type Chat = { messages?: unknown };
const lastAt = (c: unknown) => {
  const m = (c as Chat | null)?.messages;
  const last = Array.isArray(m) && m.length ? (m[m.length - 1] as { at?: unknown } | null) : null;
  return typeof last?.at === 'string' ? last.at : '';
};

/**
 * The save as text, at most `limit` characters when its chats are what makes it big: each chat keeps its newest
 * FIT_MESSAGES, and the chats with the newest messages are kept while they fit (in their own order).
 */
export function fitSave(state: unknown, limit = SAVE_LIMIT): string {
  const text = JSON.stringify(state);
  if (text.length <= limit || !state || typeof state !== 'object') return text;
  const all = (state as { conversations?: unknown }).conversations;
  if (!Array.isArray(all)) return text;
  const rest = JSON.stringify({ ...state, conversations: [] }).length;
  const newestFirst = all.map((c, i) => ({ c, i, at: lastAt(c) })).sort((a, b) => (a.at === b.at ? a.i - b.i : a.at < b.at ? 1 : -1));
  const kept: { c: unknown; i: number }[] = [];
  let size = rest;
  for (const { c, i } of newestFirst) {
    const m = (c as Chat | null)?.messages;
    const cut = Array.isArray(m) && m.length > FIT_MESSAGES ? { ...(c as object), messages: m.slice(-FIT_MESSAGES) } : c;
    const n = JSON.stringify(cut).length + 1;
    if (size + n > limit) break;
    size += n;
    kept.push({ c: cut, i });
  }
  return JSON.stringify({ ...state, conversations: kept.sort((a, b) => a.i - b.i).map((k) => k.c) });
}
