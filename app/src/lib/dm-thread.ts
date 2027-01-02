// Live chats: how the messages the server holds for one thread join the copy kept on this phone. lib/live/messages
// fetches them and the store applies them through these functions. Pure (no React, no API client), so the node
// tests can check them.
//
// Every server message has an id. `after` is the highest id this phone has settled for the thread: shown here, or
// shown and then deleted here. Ids at or below it are never added again, which is what keeps a deleted message or
// chat deleted. `hidden` holds the ids above `after` that were deleted before the next sync settled them.
import type { Conversation } from '@/data/mock';
import { parseDmGift } from '@/lib/dm-gift-fx';
import { parsePayCard } from '@/lib/pay-info';
import { parseShopGiftCard } from '@/lib/shop-gift-core';

export type ChatMessage = Conversation['messages'][number];
/** A message as GET /api/messages returns it (lib/api DirectMessage). */
export type ServerDm = {
  id: number;
  from: string;
  to: string;
  text: string;
  image?: string | null;
  /** An event sent with it (newer servers); the card opens it. */
  event?: { id: number; title: string | null; startsAt?: string | null } | null;
  createdAt: string;
  readAt?: string | null;
  /** An automatic message or a quick reply (newer servers, server/api/auto-chat.mjs); the bubble labels it. */
  source?: string;
  /** The line of a gift sent from the chat (newer servers): which gift and how many (lib/dm-gift-fx parseDmGift). */
  gift?: unknown;
  /** Newer servers (27 Nov 2026): the message it answers, a take-back, a paid photo. Read defensively below. */
  replyTo?: unknown;
  retracted?: unknown;
  paidPhoto?: unknown;
  /** A Coins Bank's WhatsApp number or IBAN, as sent (Dec 2026 servers; lib/pay-info). */
  card?: unknown;
  /** A voice message (Sesli mesaj, servers from 17 Dec 2026): its recording and length in ms. */
  voice?: unknown;
};
/** The card of a server message's event, or undefined. */
const eventCard = (d: ServerDm) => (d.event && Number.isSafeInteger(d.event.id) ? { event: { id: d.event.id, title: d.event.title ?? 'Etkinlik', startsAt: d.event.startsAt ?? null } } : null);
export type ThreadSync = {
  peer: string;
  after: number;
  hidden?: readonly number[];
  /** What was deleted on this phone for good: single messages, and a whole chat up to an id. Kept under `after` too, since the older pages and a chat coming back to the phone would bring it again. */
  gone?: Gone;
  /** An older page (the chat was scrolled up): messages above the oldest one here come in too. */
  older?: boolean;
  /** More came than one sync reads: the lines here older than this id leave, and come again as the chat is scrolled up, so no gap stays in the middle. */
  from?: number;
};
export type Gone = { upTo?: number; ids?: readonly number[] };
/** Whether message `id` was deleted on this phone. */
export const isGone = (g: Gone | undefined, id: number) => id <= (g?.upTo ?? 0) || !!g?.ids?.includes(id);
/** Single messages kept as deleted per chat, the newest ones. */
const GONE_MAX = 1000;
/** `g` with these deleted as well; `whole`: the chat itself, everything up to its newest one. The same object when nothing is new. */
export function addGone(g: Gone, sids: readonly (number | undefined)[], whole = false): Gone {
  const fresh = sids.filter((id): id is number => id !== undefined && !isGone(g, id));
  if (!fresh.length) return g;
  if (whole) {
    const upTo = Math.max(...fresh, g.upTo ?? 0);
    return { upTo, ids: (g.ids ?? []).filter((id) => id > upTo) };
  }
  return { ...g, ids: [...new Set([...(g.ids ?? []), ...fresh])].sort((a, b) => a - b).slice(-GONE_MAX) };
}
const SOURCES = ['auto_streamer', 'auto_opener', 'quick_reply'];
/** A follow's line (newer servers, server/api/social.mjs): "X seni takip etti", drawn as a note, not a message. */
const followOf = (d: ServerDm) => (d.source === 'follow' ? { follow: true as const } : null);
/** A call nobody answered (newer servers, server/api/one-on-one.mjs missedLine): a note with "Geri ara", not a message. */
const missedOf = (d: ServerDm) => (d.source === 'call' ? { missed: (/görüntülü/i.test(d.text) ? 'video' : 'voice') as 'voice' | 'video' } : null);
/** "Şimdi müsaitim, arayabilirsin" (servers from Jan 2027, one-on-one.mjs /api/calls/ready): the emoji says which kind of call it answers. */
const readyOf = (d: ServerDm) => (d.source === 'ready' ? { ready: (d.text.startsWith('📹') ? 'video' : 'voice') as 'voice' | 'video' } : null);
/** The source of an automatic message or a quick reply, or nothing (a message typed by its writer, an older server). */
const sourceOf = (d: ServerDm) => (typeof d.source === 'string' && SOURCES.includes(d.source) ? { source: d.source as 'auto_streamer' | 'auto_opener' | 'quick_reply' } : null);
/** A gift's line: its gift, or nothing (a typed message, an older server, a malformed field). */
const giftOf = (d: ServerDm) => {
  const gift = parseDmGift(d.gift);
  return gift ? { gift } : null;
};

/** A Coins Bank's card (its WhatsApp number or an IBAN), or nothing: the bubble then shows the text. */
const cardOf = (d: ServerDm) => {
  const card = parsePayCard(d.card);
  return card ? { card } : null;
};

/** A Mağaza hediyesi's card, or nothing (an older server, a malformed one: the bubble shows the text). */
const shopGiftOf = (d: ServerDm) => {
  const shopGift = parseShopGiftCard(d.card);
  return shopGift ? { shopGift } : null;
};

/** A voice message's recording and length, or nothing (a typed message, an older server, a malformed field). */
export const voiceOf = (d: Pick<ServerDm, 'voice'>) => {
  const v = d.voice as { url?: unknown; ms?: unknown } | null | undefined;
  if (!v || typeof v !== 'object' || typeof v.url !== 'string' || !v.url) return null;
  return { voice: { url: v.url, ms: typeof v.ms === 'number' && v.ms > 0 ? v.ms : 0 } };
};
/** What this app calls a voice message in words (the bubble's label, the chat list, a quote). */
export const VOICE_LABEL = '🎤 Sesli mesaj';

/** The message it answers, quoted over it; nothing when missing or malformed. */
const replyOf = (d: ServerDm, peer: string) => {
  const q = d.replyTo as { id?: unknown; from?: unknown; text?: unknown; photo?: unknown } | null | undefined;
  if (!q || typeof q !== 'object' || !Number.isSafeInteger(q.id) || typeof q.text !== 'string') return null;
  return { replyTo: { sid: q.id as number, fromMe: q.from !== peer, text: q.text, photo: q.photo === true } };
};
/**
 * The quote my answer to `m` carries on this phone until the server's copy comes (server/api/messages.mjs replyOf): it
 * shows on the bubble at once, and "tekrar dene" sends the answer again with it. Undefined for a message the server
 * doesn't know by id.
 */
export function quoteOf(m: ChatMessage): ChatMessage['replyTo'] {
  if (m.sid === undefined) return undefined;
  return { sid: m.sid, fromMe: m.fromMe, text: m.paidPhoto ? 'Ücretli fotoğraf' : m.text, photo: !!m.image && !m.paidPhoto };
}
/** Taken back by its writer, or a paid photo gone unopened. */
const retractedOf = (d: ServerDm) => (d.retracted === 'unsent' || d.retracted === 'expired' ? { retracted: d.retracted as 'unsent' | 'expired' } : null);
/** A paid photo's price and state. */
const paidOf = (d: ServerDm) => {
  const p = d.paidPhoto as { price?: unknown; state?: unknown; until?: unknown } | null | undefined;
  if (!p || typeof p !== 'object' || typeof p.price !== 'number' || !(p.price > 0) || !['locked', 'open', 'expired'].includes(p.state as string)) return null;
  return { paidPhoto: { price: p.price, state: p.state as 'locked' | 'open' | 'expired', until: typeof p.until === 'string' ? p.until : '' } };
};
/** What the bubble and the chat list say: a locked paid photo in this app's words (the server's are for older apps). */
const textOf = (d: ServerDm, mine: boolean) => {
  const p = paidOf(d)?.paidPhoto;
  if (p && p.state === 'locked' && !mine) return `🔒 Ücretli fotoğraf · ${p.price} jeton`;
  const ready = readyOf(d);
  if (ready) return ready.ready === 'video' ? '📹 Şimdi müsaitim, arayabilirsin' : '📞 Şimdi müsaitim, arayabilirsin';
  // The server's words for a voice message ask older apps to update; this one plays it.
  return voiceOf(d) ? VOICE_LABEL : d.text;
};
/** A paid photo that went unopened is gone from the recipient's chat (owners, 27 Nov 2026: "mesaj silinsin"). */
const goneForMe = (d: ServerDm, mine: boolean) => !mine && d.retracted === 'expired';

const pad = (n: number) => String(n).padStart(2, '0');
/** 'HH:MM' of an ISO time on this phone's clock, or '' when it can't be read. */
export function clockOf(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const isMine = (d: ServerDm, peer: string) => d.from !== peer;
const withoutFailure = ({ failed: _failed, noRetry: _noRetry, ...m }: ChatMessage): ChatMessage => m;

/** The server's messages in the server's order; one it doesn't know yet (on its way, failed) stays after the one it follows. */
function inPlace(list: ChatMessage[]) {
  let at = 0;
  const keyed = list.map((m, i) => ({ m, i, k: (at = m.sid ?? at) }));
  return keyed.sort((a, b) => a.k - b.k || a.i - b.i).map((x) => x.m);
}

/**
 * Adds the server's messages that this phone hasn't settled yet, both directions, with the server's time. My own
 * message that this phone sent but never heard back about (the app closed before the answer) is matched by its
 * text and gets the server id instead of a second copy. Also marks my messages the other person has read.
 * `incoming` counts the other person's messages that were added.
 */
export function mergeThread(local: readonly ChatMessage[], server: readonly ServerDm[], sync: ThreadSync, absent = false) {
  const hidden = new Set(sync.hidden ?? []);
  const from = sync.from ?? 0;
  const out = local.filter((m) => m.sid === undefined || m.sid >= from);
  // A settled message this phone doesn't have was deleted here, except above the oldest one it has (the phone keeps only
  // the newest lines) and in a chat it doesn't have at all (`absent`: the save had no room for it, lib/save-fit).
  const top = absent ? Infinity : sync.older ? Math.min(...out.map((m) => m.sid ?? Infinity)) : 0;
  const known = new Map<number, number>();
  out.forEach((m, i) => m.sid !== undefined && known.set(m.sid, i));
  let incoming = 0;
  let changed = out.length !== local.length;
  let late = false;
  const drop = new Set<number>();
  for (const d of [...server].sort((a, b) => a.id - b.id)) {
    const at = known.get(d.id);
    if (at !== undefined) {
      // Already here: the read receipt, and what can happen to a message after it arrived (taken back, a paid photo
      // opened or gone, the quote its answer carries).
      if (isMine(d, sync.peer) && d.readAt && !out[at].read) {
        out[at] = { ...out[at], read: true };
        changed = true;
      }
      const cur = out[at];
      if (goneForMe(d, isMine(d, sync.peer))) {
        drop.add(at);
        changed = true;
        continue;
      }
      const r = retractedOf(d);
      const p = paidOf(d);
      const q = replyOf(d, sync.peer);
      if ((r && cur.retracted !== r.retracted) || (p && cur.paidPhoto?.state !== p.paidPhoto.state) || (q && (!cur.replyTo || cur.replyTo.text !== q.replyTo.text))) {
        const { image: _image, voice: _voice, ...rest } = cur;
        const { card: _card, shopGift: _shopGift, ...kept } = rest;
        out[at] = { ...(r ? kept : rest), text: textOf(d, isMine(d, sync.peer)), ...(d.image && { image: d.image }), ...voiceOf(d), ...r, ...p, ...q };
        changed = true;
      }
      continue;
    }
    if (hidden.has(d.id) || isGone(sync.gone, d.id)) continue;
    const mine = isMine(d, sync.peer);
    // Settled before, so deleted here since. But theirs that the server still has as unread was never on this screen:
    // it got lost on the way in, and it comes in now, in its place.
    const lost = d.id <= sync.after && !mine && d.readAt === null;
    const old = d.id <= sync.after && d.id < top;
    if (d.id <= sync.after && !lost && !old) continue;
    if (goneForMe(d, mine)) continue;
    const seen = mine && d.readAt ? { read: true } : null;
    // My message still waiting for its answer, else one whose send failed without an answer (the server may have
    // stored it); the oldest first, as the server numbers messages in the order they arrive. A message the server
    // refused (noRetry) was never stored, so it never takes the id.
    let pending = -1;
    // A gift's line is the server's (never sent ahead from this phone), so it matches no local message either.
    if (mine && !giftOf(d) && !followOf(d) && !missedOf(d) && !readyOf(d) && !cardOf(d) && !shopGiftOf(d)) {
      // A photo is never sent ahead on this phone (it comes in from the server), so it matches no local message.
      // A voice message neither: it goes to the storage first and comes back from the server.
      const unconfirmed = (m: ChatMessage) => !d.image && !voiceOf(d) && m.fromMe && m.sid === undefined && !m.noRetry && m.text === d.text;
      pending = out.findIndex((m) => unconfirmed(m) && !m.failed);
      if (pending < 0) pending = out.findIndex(unconfirmed);
    }
    if (pending >= 0) {
      // The quote is the stored message's: the one this phone showed ahead of it goes (it matched by its words only).
      const { replyTo: _shown, ...sent } = withoutFailure(out[pending]);
      out[pending] = { ...sent, sid: d.id, at: d.createdAt, ...replyOf(d, sync.peer), ...seen };
      known.set(d.id, pending);
    } else {
      out.push({ id: `s${d.id}`, fromMe: mine, text: textOf(d, mine), time: clockOf(d.createdAt), at: d.createdAt, sid: d.id, ...(d.image && { image: d.image }), ...voiceOf(d), ...eventCard(d), ...sourceOf(d), ...giftOf(d), ...followOf(d), ...missedOf(d), ...readyOf(d), ...replyOf(d, sync.peer), ...retractedOf(d), ...paidOf(d), ...cardOf(d), ...shopGiftOf(d), ...seen });
      known.set(d.id, out.length - 1);
      // An older line that was read already is history, not news.
      if (!mine && (!old || lost)) incoming++;
    }
    if (lost || old) late = true;
    changed = true;
  }
  const kept = drop.size ? out.filter((_, i) => !drop.has(i)) : out;
  return { messages: late ? inPlace(kept) : kept, incoming, changed };
}

/**
 * What the chat list's read does with one chat: 'chat' reads the chat again (a line newer than the settled one, or a
 * change the live line told of without a newer line: a message taken back); 'last' applies only the list's own newest
 * line, so what happened to it (taken back, read) shows here without reading the chat (lib/live/messages pollMessages).
 */
export const listRead = (lastId: number, sync: ThreadSync, changed: boolean): 'chat' | 'last' => (lastId > sync.after || changed ? 'chat' : 'last');

/** The thread's new `after` once the given server messages are applied, and the deleted ids still worth keeping. */
export function settle(sync: ThreadSync, server: readonly ServerDm[]) {
  const after = Math.max(sync.after, ...server.map((d) => d.id));
  return { after, hidden: (sync.hidden ?? []).filter((id) => id > after) };
}

/** Deleting messages here: the ones the next sync would otherwise bring back. */
export const hideIds = (sync: ThreadSync, sids: readonly (number | undefined)[]) => [
  ...new Set([...(sync.hidden ?? []), ...sids.filter((id): id is number => id !== undefined && id > sync.after)]),
];

/**
 * The chats by their newest line, newest first; those with no known time keep their places after them. The same array
 * when they already stand so. The server sends its list newest first, so putting each new chat on top of the one before
 * turned the whole list over on a fresh sign-in: the unread chats were at its very end, under a badge that counted them.
 */
export function newestFirst(list: Conversation[]): Conversation[] {
  const at = (c: Conversation) => c.messages[c.messages.length - 1]?.at ?? '';
  if (list.every((c, i) => i === 0 || at(list[i - 1]) >= at(c))) return list;
  return [...list].sort((a, b) => (at(a) === at(b) ? 0 : at(a) < at(b) ? 1 : -1));
}

/**
 * The conversation list after a sync of one thread. `unread` is the server's count, or null when the thread was read
 * on its own (an open chat): then the new messages from the other person are added to the local count. A count the
 * server lowered (read on another phone) is taken; it only goes up with new messages, so a chat being read here
 * doesn't light up again. A chat with nothing to show is not created.
 */
export function applyThread(list: Conversation[], userId: string, server: readonly ServerDm[], sync: ThreadSync, unread: number | null): Conversation[] {
  const i = list.findIndex((c) => c.userId === userId);
  const conv = i >= 0 ? list[i] : undefined;
  const r = mergeThread(conv?.messages ?? [], server, sync, !conv);
  const local = conv?.unread ?? 0;
  const count = unread === null ? local + r.incoming : !conv || r.incoming > 0 ? unread : Math.min(local, unread);
  if (!conv) return r.messages.length ? newestFirst([{ id: `c-${userId}`, userId, messages: r.messages, unread: count }, ...list]) : list;
  if (!r.changed && count === local) return list;
  const next = { ...conv, messages: r.messages, unread: count };
  return newestFirst(r.incoming > 0 ? [next, ...list.filter((_, j) => j !== i)] : list.map((c, j) => (j === i ? next : c)));
}

/** The server took my message: it keeps the server's id and time, and any earlier failure is cleared. */
export function markSent(list: Conversation[], userId: string, ref: string, d: Pick<ServerDm, 'id' | 'createdAt'>): Conversation[] {
  const i = list.findIndex((c) => c.userId === userId);
  const conv = i >= 0 ? list[i] : undefined;
  const at = conv ? conv.messages.findIndex((m) => m.ref === ref) : -1;
  // Deleted meanwhile: nothing to do.
  if (!conv || at < 0) return list;
  const holder = conv.messages.findIndex((m) => m.sid === d.id);
  // A sync already matched it by its text.
  if (holder === at) return list;
  const sent = conv.messages[at];
  const messages = conv.messages.map((m, j) => {
    if (j === at) return { ...withoutFailure(m), sid: d.id, at: d.createdAt, ...(holder >= 0 && conv.messages[holder].read ? { read: true } : null) };
    if (j !== holder) return m;
    // A sync gave this id to another message of mine with the same text (sent twice, the later one stored first):
    // that one takes what this one held instead, and its own answer settles it.
    const { sid: _sid, read: _read, ...rest } = m;
    return { ...rest, ...(sent.sid !== undefined ? { sid: sent.sid, at: sent.at } : null), ...(sent.read ? { read: true } : null) };
  });
  return list.map((c, j) => (j === i ? { ...conv, messages } : c));
}
