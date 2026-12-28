// Room chat feed: one event history for the room, three filters over it (Tümü / Hediyeler / Sohbet).
// Filters only choose what is shown; they never fetch, rebuild, re-run or delete anything. Events are
// added once by id (a re-delivered event is ignored) and the history keeps the newest events of each kind
// separately, so a busy chat never pushes gifts out of the Hediyeler tab.

export type FeedKind = 'chat' | 'gift' | 'system' | 'bot';
export type FeedTab = 'all' | 'gifts' | 'chat';
export type GiftEvent = { fromId: string; toIds: string[]; emoji: string; name: string; count: number; /** Catalog gift id (picks the gift's image). */ giftId?: string };
export type FeedMsg = {
  id: string;
  kind?: FeedKind;
  userId?: string;
  text: string;
  system?: boolean;
  /** A note from SimilarClub itself (the community rules shown on entering a room): drawn as a notice, not a line. */
  notice?: boolean;
  /** A system line in its own colours: 'birthday', an arrival on their birthday (lib/room-entrance birthdayArrivalLine);
   *  'pk', a PK's result, several lines (lib/pk-result-line). */
  tone?: 'birthday' | 'pk';
  bot?: boolean;
  /** Someone came in: the room's message settings can leave these out. */
  join?: boolean;
  gift?: GiftEvent;
  /** A system line's gift picture, drawn before its text (Profil izleri: the gift that left or cleaned a mark). */
  icon?: { giftId: string; emoji: string };
  /** The person a system line is about (local id; "X odaya girdi"): a tap on the line opens their person card. */
  about?: string;
  /** My message could not be sent (no connection); kept locally with a retry. */
  status?: 'failed';
  /** Arrival time (ms), used to keep order when buffered events are merged after a reconnect. */
  at?: number;
  /** Ids of the repeats stacked onto this gift line (their events are already counted in `gift.count`). */
  stacked?: string[];
};

/**
 * Classification rule:
 *  - chat:   a person's own message in the room chat;
 *  - gift:   gift sends, paid effect gifts and their announcement lines;
 *  - bot:    the labeled room bot;
 *  - system: everything else (joins, mic changes, moderation, PK status, announcements, envelopes).
 * Tümü shows all four; Hediyeler only gifts; Sohbet only chat. Nothing unknown falls into Sohbet: a message
 * without an author is never treated as chat.
 */
export function kindOf(m: FeedMsg): FeedKind {
  if (m.kind) return m.kind;
  if (m.gift) return 'gift';
  if (m.bot) return 'bot';
  if (m.userId && !m.system) return 'chat';
  return 'system';
}
export const TAB_KINDS: Record<FeedTab, readonly FeedKind[]> = { all: ['chat', 'gift', 'system', 'bot'], gifts: ['gift'], chat: ['chat'] };
export const inTab = (m: FeedMsg, tab: FeedTab) => TAB_KINDS[tab].includes(kindOf(m));
export const filterFeed = (list: FeedMsg[], tab: FeedTab) => (tab === 'all' ? list : list.filter((m) => inTab(m, tab)));

/** More new lines than this at once: the list starts again from the newest (cameAtOnce). */
const AT_ONCE = 5;
/**
 * Whether many lines came at once above the one that was newest (`newest`, then `next`), newest first: back from the
 * background, where the chat stands still, or after a lost connection. A list that follows the newest line keeps its old
 * place then and would show "↓ N yeni" to someone who was reading the newest. A newest line that was only deleted
 * (`next` is first now) is no news.
 */
export function cameAtOnce(list: readonly { id: string }[], newest: string | undefined, next: string | undefined): boolean {
  if (newest === undefined || list.length <= AT_ONCE) return false;
  const before = list.findIndex((m) => m.id === newest);
  return before < 0 ? list[0].id !== next : before > AT_ONCE;
}

/** Newest events kept per kind. */
export const FEED_CAPS: Record<FeedKind, number> = { chat: 300, gift: 200, system: 150, bot: 40 };

/** Repeats further apart than this start a line of their own. */
export const GIFT_STACK_MS = 60_000;
const people = (ids: string[]) => [...ids].sort().join(',');
/** The same sender sending the same gift to the same people again right after (owners, 1 Dec 2026: the repeat wheel
 *  showed one line per tap): it adds to the line above as "x N" instead of a line of its own. */
export function stacksOnto(prev: FeedMsg | undefined, m: FeedMsg): boolean {
  const a = prev?.gift;
  const b = m.gift;
  if (!prev || !a || !b || prev.status || m.kind || prev.kind) return false;
  if (prev.at !== undefined && m.at !== undefined && (m.at < prev.at || m.at - prev.at > GIFT_STACK_MS)) return false;
  return a.fromId === b.fromId && (a.giftId ?? a.name) === (b.giftId ?? b.name) && people(a.toIds) === people(b.toIds);
}
function stack(prev: FeedMsg, m: FeedMsg): FeedMsg {
  const count = prev.gift!.count + m.gift!.count;
  // The count in the line's words ("… x5 gönderdi"), wherever the language puts it.
  const [base, was] = m.text.includes(`x${m.gift!.count}`) ? [m.text, `x${m.gift!.count}`] : [prev.text, `x${prev.gift!.count}`];
  const at = base.lastIndexOf(was);
  const text = at < 0 ? base : `${base.slice(0, at)}x${count}${base.slice(at + was.length)}`;
  return { ...prev, gift: { ...prev.gift!, count }, text, at: m.at ?? prev.at, stacked: [...(prev.stacked ?? []), m.id] };
}

/** Adds new events once by id, keeps arrival order, stacks a repeated gift onto its line, trims each kind to its cap.
 *  Returns `list` itself when nothing is new. */
export function mergeFeed(list: FeedMsg[], incoming: FeedMsg[]): FeedMsg[] {
  const ids = new Set(list.flatMap((m) => [m.id, ...(m.stacked ?? [])]));
  const fresh = incoming.filter((m) => {
    if (ids.has(m.id)) return false;
    ids.add(m.id);
    return true;
  });
  if (!fresh.length) return list;
  // Events buffered while offline can be older than the newest shown one: put them back in time order (stable).
  const lastAt = list[list.length - 1]?.at ?? 0;
  let all: FeedMsg[];
  if (fresh.some((m) => (m.at ?? Infinity) < lastAt)) {
    all = [...list, ...fresh].map((m, i) => [m, i] as const).sort(([a, i], [b, j]) => (a.at ?? 0) - (b.at ?? 0) || i - j).map(([m]) => m);
  } else {
    all = [...list];
    for (const m of fresh) {
      if (stacksOnto(all[all.length - 1], m)) all[all.length - 1] = stack(all[all.length - 1], m);
      else all.push(m);
    }
  }
  const seen: Partial<Record<FeedKind, number>> = {};
  const kept: FeedMsg[] = [];
  for (let i = all.length - 1; i >= 0; i--) {
    const k = kindOf(all[i]);
    seen[k] = (seen[k] ?? 0) + 1;
    if (seen[k]! <= FEED_CAPS[k]) kept.push(all[i]);
  }
  return kept.reverse();
}
