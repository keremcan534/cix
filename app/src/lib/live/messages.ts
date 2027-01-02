// Live mode direct messages (lib/live): messages to real people go to the server (api.sendDm). The threads on
// the phone are a copy of the server's: the conversation list is read by LiveSync, an open chat reads its own thread
// when the live line says it changed (every 30 s besides, every 3 s while the line is down), and both directions come
// in with the server's time (lib/dm-thread).
// Per person the phone keeps the highest server message id it has settled ("seen") and the ids deleted here
// that are above it, so a restart adds nothing twice and a deleted message or chat stays deleted. Signing out
// forgets both: the next sign-in rebuilds the chats from the server.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import * as api from '@/lib/api';
import { isContactBlocked } from '@/lib/contact-filter';
import { LINE_REPORT_REASONS, dmReportBody } from '@/lib/line-report';
import type { PickedImage } from '@/lib/live/profile';
import { addGone, hideIds, isGone, listRead, settle, type Gone, type ServerDm, type ThreadSync } from '@/lib/dm-thread';
import { markChatOpen } from '@/lib/open-chat';
import { rideSave } from '@/lib/persist';
import { noteRefusal } from '@/lib/sanctions';
import { liveMode, message, myServerId, rememberUser, toLocal, toServer } from '@/lib/live';
import { lineOpen, onLine } from '@/lib/live/live-line';
import { forgetAutoChat, noteThread } from '@/lib/live/auto-chat';
import { forgetGiftFx } from '@/lib/live/gift-fx-seen';
import { isServerId, putServerUser, serverUserKnown, userById } from '@/data/mock';
import { forgetPresence, notePresence, parsePresence, presenceFields } from '@/lib/presence';

const SEEN_KEY = 'similarclub:dm-seen';
const HIDDEN_KEY = 'similarclub:dm-hidden';
const GONE_KEY = 'similarclub:dm-gone';
/** GET /api/messages page size (server/api/messages.mjs). */
const PAGE = 50;
/** An open chat reads its thread this often while the live line is down (nothing tells it of a new message then). */
const THREAD_MS = 3_000;
/**
 * And this often while the line is open: the line tells it at once of each change in it (a message, its reading, a
 * gift, a reward; the server tells this app of every message, also those that send no push: GET /api/live?dm=1).
 */
const THREAD_LINE_MS = 30_000;

type Saved = { seen: Record<string, number>; hidden: Record<string, number[]>; /** What was deleted here for good (lib/dm-thread Gone). */ gone: Record<string, Gone> };
let saved: Saved | null = null;
/**
 * What the disk has. "Seen" goes there only after the chats it speaks of (lib/persist rideSave): written first, an app
 * closed in between (a message read in the background, where the timer of the chats' save stands still) came back with
 * the message marked as in but not in the chat, and never asked for it again (the owners' screenshots, 19 Dec 2026).
 */
let disk: Saved = { seen: {}, hidden: {}, gone: {} };
/**
 * Chats where a message changed without a newer one coming (the live line's message_unsent: a message taken back):
 * the next list read reads each of them again, whatever chat is open.
 */
const changed = new Set<string>();
/** The live line said a message of mine with `peer` (their server id) changed: the next list read reads the chat. */
export function markThreadChanged(peer: string) {
  changed.add(peer);
}
// Bumped on sign-out: a sync that started for the previous account doesn't write into the next one.
let gen = 0;

function record<T>(raw: string | null): Record<string, T> {
  const v: unknown = raw ? JSON.parse(raw) : {};
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, T>) : {};
}
async function load(): Promise<Saved> {
  if (saved) return saved;
  try {
    const [seen, hidden, gone] = await Promise.all([AsyncStorage.getItem(SEEN_KEY), AsyncStorage.getItem(HIDDEN_KEY), AsyncStorage.getItem(GONE_KEY)]);
    saved = { seen: record<number>(seen), hidden: record<number[]>(hidden), gone: record<Gone>(gone) };
    disk = copyOf(saved);
  } catch {
    saved = { seen: {}, hidden: {}, gone: {} };
  }
  return saved;
}
const copyOf = (s: Saved): Saved => ({ seen: { ...s.seen }, hidden: { ...s.hidden }, gone: { ...s.gone } });
function write(s: Saved) {
  disk = s;
  void AsyncStorage.multiSet([
    [SEEN_KEY, JSON.stringify(s.seen)],
    [HIDDEN_KEY, JSON.stringify(s.hidden)],
    [GONE_KEY, JSON.stringify(s.gone)],
  ]).catch(() => {});
}
/** "Seen" or the hidden ids moved since the disk's copy. */
let moved = false;
rideSave(() => {
  if (!moved || !saved) return () => {};
  const g = gen;
  const s = copyOf(saved);
  return () => {
    if (g !== gen) return;
    moved = !!saved && JSON.stringify(saved) !== JSON.stringify(s);
    write(s);
  };
});
const syncOf = (s: Saved, peer: string): ThreadSync => ({ peer, after: s.seen[peer] ?? 0, hidden: s.hidden[peer] ?? [], gone: s.gone[peer] });
/** `sync` with what is deleted by now: a chat or message deleted while the server was being read stays deleted. */
const stillGone = (sync: ThreadSync): ThreadSync => ({ ...sync, gone: saved?.gone[sync.peer] ?? sync.gone });

const readTimers = new Map<string, ReturnType<typeof setTimeout>>();

/** Signed out: the next account on this phone reads its chats from the server again. */
export function forgetSeen() {
  gen++;
  saved = { seen: {}, hidden: {}, gone: {} };
  disk = { seen: {}, hidden: {}, gone: {} };
  moved = false;
  changed.clear();
  readTimers.forEach(clearTimeout);
  readTimers.clear();
  forgetAutoChat();
  forgetGiftFx();
  forgetPresence();
  void AsyncStorage.multiRemove([SEEN_KEY, HIDDEN_KEY, GONE_KEY]).catch(() => {});
}

/**
 * The store starts from its save (the app opened, or its screens built again in a running app): "seen" too, so it never
 * speaks of a message the save doesn't have. A read on its way for the store before it is dropped.
 */
export function restartSeen() {
  gen++;
  saved = null;
  moved = false;
  waiting.clear();
}

/** A chat with a real person (free, no demo replies, sent through the server). */
export const isLiveUser = (id: string) => liveMode() && isServerId(id);

/** What the store offers this file: applying a synced thread (lib/dm-thread applyThread). */
export type Inbox = {
  importDms: (userId: string, dms: readonly ServerDm[], sync: ThreadSync, unread: number | null) => void;
  /** My pins (local id → when) and my deleted chats (local id → their lines up to this server id), as the server has them. */
  takeChatPrefs?: (pins: Record<string, string>, deletedUpTo: Record<string, number>) => void;
};
/**
 * `coins`: a paid message (1v1, lib/live/one-on-one) the balance couldn't pay. `price`: its price moved since the chat
 * showed it (nothing was taken): the price now, which a retry pays once the chat shows it.
 */
export type SendResult =
  | { ok: true; message: api.DirectMessage }
  | { ok: false; reason: string; retry: boolean; contact?: boolean; coins?: boolean; /** The day's greetings are used up (server greet_quota). */ quota?: boolean; price?: number };

/** A retry can help: no connection, the rate limit, or the server failing. Other refusals stay the same. */
const retryable = (e: unknown) => !(e instanceof api.ApiError) || e.status === 0 || e.status === 429 || e.status >= 500;

/**
 * Sends a message I already put in the local thread. `ref` is its request id: a retry sends the same one, so
 * the server never stores it twice. `done` gets the stored message, or the reason it didn't go (shown on the
 * bubble, with "tekrar dene" only when a retry can help). `contact` is true when the server refused it for
 * contact details (lib/contact-filter): sending it again would fail the same way. `event`: an Etkinlik Merkezi event
 * the message carries (the other side's app draws its card). `price`: what the message costs me as the chat shows it
 * (api.sendDm); none (Selam, a shared event or room) sends none, as older apps do.
 */
export function liveDm(to: string, text: string, ref: string, done: (r: SendResult) => void, event?: number, replyTo?: number, price?: number) {
  const id = toServer(to);
  if (!id) return done({ ok: false, reason: 'Kullanıcı bulunamadı', retry: false });
  api
    .sendDm(id, text, ref, undefined, event, { replyTo, price })
    // "Seen" stays where the sync left it: moving it up to my message would skip a reply with a lower id that is
    // already on the server. The next sync finds my message by its id.
    .then((m) => done({ ok: true, message: m }))
    .catch((e) => {
      // Muted for DMs (403 muted): the details and the appeal open, besides the note on the bubble.
      noteRefusal(e, true);
      const coins = e instanceof api.ApiError && (e.data.code === 'insufficient' || e.data.code === 'reward_coins_only');
      const quota = e instanceof api.ApiError && e.data.code === 'greet_quota';
      // A moved price took nothing: sending it again (the same ref) pays the price the chat shows by then.
      const moved = api.movedPrice(e);
      done({ ok: false, reason: message(e), retry: retryable(e) || moved !== undefined, contact: isContactBlocked(e), coins, quota, ...(moved !== undefined && { price: moved }) });
    });
}

// One sync at a time (LiveSync's reads, an open chat, a return to the foreground): each reads and moves "seen".
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(job: () => Promise<T>): Promise<T> {
  const run = queue.then(job, job);
  queue = run.catch(() => {});
  return run;
}

/**
 * Whether `peer` is online, as the server said it (lib/presence): onto the person the screens read (userById), and a
 * redraw when it changed. Nothing said (an older server, a malformed answer) leaves what was known.
 */
function applyPresence(peer: string, raw: unknown, name?: string) {
  const p = parsePresence(raw);
  if (!p || peer === myServerId()) return;
  // A known person keeps the name known; one not known yet takes the list's (a thread alone doesn't make them known).
  const known = serverUserKnown(peer) ? userById(peer).name : undefined;
  const shown = typeof name === 'string' && name ? name : known;
  if (!shown) return;
  putServerUser({ id: peer, name: shown, ...presenceFields(p) });
  notePresence(peer, p);
}

/** A page of the thread; the newest one also tells the open chat its rewards, fees, the server's clock (lib/live/auto-chat) and whether they are online (the header). */
const page = (peer: string, before?: number) =>
  api.apiRequest<{ messages: api.DirectMessage[]; serverNow?: string; peer?: unknown }>('GET', `/api/messages?with=${encodeURIComponent(peer)}${before ? `&before=${before}` : ''}`).then((r) => {
    const rows = Array.isArray(r?.messages) ? r.messages : [];
    if (!before) {
      noteThread(peer, rows, r?.serverNow);
      applyPresence(peer, r?.peer);
    }
    return rows;
  });

async function syncPeer(peer: string, app: Inbox, unread: number | null) {
  const g = gen;
  const s = await load();
  const sync = syncOf(s, peer);
  let rows = await page(peer);
  const all = [...rows];
  // More new messages than one page since the last sync: read back to the last settled one. A first sync (after
  // signing in) takes the newest page only; the older ones come as the chat is scrolled up (olderDms).
  for (let n = 0; sync.after > 0 && rows.length >= PAGE && n < 4; n++) {
    const oldest = Math.min(...rows.map((m) => m.id));
    if (oldest <= sync.after) break;
    rows = await page(peer, oldest);
    all.push(...rows);
  }
  if (g !== gen || !myServerId()) return;
  // Still not down to the settled one: the chat starts from the oldest line read, with no gap under it.
  const oldest = Math.min(...all.map((m) => m.id));
  const gap = sync.after > 0 && rows.length >= PAGE && oldest > sync.after;
  app.importDms(toLocal(peer), all, stillGone(gap ? { ...sync, from: oldest } : sync), unread);
  const next = settle(sync, all);
  // Written only when it moved: an open chat is read again and again with nothing new.
  if (next.after === sync.after && sameIds(next.hidden, sync.hidden)) return;
  s.seen[peer] = next.after;
  if (next.hidden.length) s.hidden[peer] = next.hidden;
  else delete s.hidden[peer];
  moved = true;
}
const sameIds = (a: readonly number[], b: readonly number[] = []) => a.length === b.length && a.every((id, i) => id === b[i]);

/** The conversation list: chats with new messages are synced; the rest only take the server's unread count. */
export function pollMessages(app: Inbox) {
  return serial(async () => {
    if (!myServerId()) return;
    const g = gen;
    const { conversations: list, deletedUpTo } = await api.conversations();
    const s = await load();
    for (const c of list) {
      if (g !== gen) return;
      rememberUser(c.user);
      const peer = c.user.id;
      // Newer servers: the green dot and the "Çevrimiçi" filter (lib/presence).
      applyPresence(peer, c.user, c.user.name);
      const sync = syncOf(s, peer);
      if (listRead(c.last.id, sync, changed.delete(peer)) === 'chat') await syncPeer(peer, app, c.unread);
      // Nothing newer: the list's own newest line still brings what happened to it (taken back, read) to this phone.
      else app.importDms(toLocal(peer), c.last ? [c.last] : [], sync, c.unread);
    }
    if (g !== gen) return;
    // Pins and deletes made on any phone (Dec 2026 servers; an older one sends neither).
    const pins: Record<string, string> = {};
    for (const c of list) if (typeof c.pinnedAt === 'string') pins[toLocal(c.user.id)] = c.pinnedAt;
    const cleared: Record<string, number> = {};
    for (const [peer, upto] of Object.entries(deletedUpTo ?? {})) if (typeof upto === 'number') cleared[toLocal(peer)] = upto;
    app.takeChatPrefs?.(pins, cleared);
  });
}

// A thread read waiting its turn in the queue: another ask for the same chat joins it, since it reads after the ask
// anyway. A slow server used to collect a read every 3 s per open chat, all sent at once when it came back.
const waiting = new Map<string, Promise<void>>();

/** One thread now (a chat being opened or read). */
export function syncThread(userId: string, app: Inbox) {
  const peer = toServer(userId);
  if (!isLiveUser(userId) || !peer || !myServerId()) return Promise.resolve();
  const queued = waiting.get(peer);
  if (queued) return queued;
  const job = serial(() => {
    waiting.delete(peer);
    return syncPeer(peer, app, null);
  });
  waiting.set(peer, job);
  return job;
}

/** Pages one scroll reads at most when everything on them was deleted here. */
const OLDER_PAGES = 5;
/**
 * The page before message `before` of a chat (the phone keeps only the newest ones; the server has them all), put above
 * what the phone has. Returns where the next one starts, and whether the chat's beginning was reached. Throws when the
 * server can't be read.
 */
export function olderDms(userId: string, app: Inbox, before?: number): Promise<{ before?: number; end: boolean }> {
  const peer = toServer(userId);
  if (!isLiveUser(userId) || !peer || !myServerId()) return Promise.resolve({ before, end: true });
  return serial(async () => {
    const g = gen;
    const sync = syncOf(await load(), peer);
    let at = before;
    for (let n = 0; n < OLDER_PAGES; n++) {
      const rows = await page(peer, at);
      if (g !== gen || !myServerId() || !rows.length) return { before: at, end: true };
      at = Math.min(...rows.map((m) => m.id));
      app.importDms(toLocal(peer), rows, stillGone({ ...sync, older: true }), null);
      if (rows.length < PAGE) return { before: at, end: true };
      if (rows.some((m) => !isGone(sync.gone, m.id))) break;
    }
    return { before: at, end: false };
  });
}

/** What the live line says changed in my chat with `peer`: a message, its reading, a gift, a reward, a follow line. */
const THREAD_NEWS = ['message', 'message_read', 'gift', 'message_unsent', 'message_opened', 'follow'];
const threadNews = (e: { type: string; from?: unknown; to?: unknown }, peer: string | null) =>
  e.type === 'reconnected' || (THREAD_NEWS.includes(e.type) && e.from === peer) || (e.type === 'message_reward' && (e.from === peer || e.to === peer));

/**
 * While a chat with a real person is on screen, its thread is read on opening, at once when the live line says it
 * changed, and every 30 s besides (every 3 s while the line is down).
 */
export function useLiveThread(userId: string, app: Inbox) {
  const appRef = useRef(app);
  useEffect(() => {
    appRef.current = app;
  });
  useEffect(() => {
    if (!isLiveUser(userId)) return;
    let last = 0;
    const read = () => {
      if (AppState.currentState !== 'active') return;
      last = Date.now();
      void syncThread(userId, appRef.current).catch(() => {});
    };
    read();
    // Half a second early is on time: the timer looks every THREAD_MS, not at the exact moment.
    const t = setInterval(() => (!lineOpen() || Date.now() - last >= THREAD_LINE_MS - 500) && read(), THREAD_MS);
    // The live line: a message or a gift from this person (a gift from the chat is a line in it), my messages read by
    // them, a reward settled between us, or the line back after a drop, shows at once.
    const peer = toServer(userId);
    const off = onLine((e) => {
      if (threadNews(e, peer)) read();
    });
    const closed = peer ? markChatOpen(peer) : undefined;
    return () => {
      clearInterval(t);
      off();
      closed?.();
    };
  }, [userId]);
}

/** Deleted on this phone: a sync doesn't bring these server messages back (the server keeps its copy). `whole`: the chat itself. */
export async function hideDms(userId: string, sids: readonly (number | undefined)[], whole = false) {
  const peer = toServer(userId);
  if (!isLiveUser(userId) || !peer) return;
  const s = await load();
  const was = syncOf(s, peer).hidden;
  const hidden = hideIds(syncOf(s, peer), sids);
  const had = s.gone[peer] ?? {};
  const gone = addGone(had, sids, whole);
  // Nothing new to hide (deleted before): nothing to write.
  if (sameIds(hidden, was) && gone === had) return;
  s.hidden[peer] = hidden;
  s.gone[peer] = gone;
  // At once, beside the "seen" the disk has: those it still holds for this chat stay hidden too.
  write({ seen: disk.seen, hidden: { ...disk.hidden, [peer]: [...new Set([...(disk.hidden[peer] ?? []), ...hidden])] }, gone: { ...disk.gone, [peer]: gone } });
}

/** A chat with a real person was read here: the server hears it shortly after (one call for a burst of reads). */
export function markLiveRead(userId: string) {
  const peer = toServer(userId);
  if (!isLiveUser(userId) || !peer || !myServerId()) return;
  const prev = readTimers.get(peer);
  if (prev) clearTimeout(prev);
  readTimers.set(
    peer,
    setTimeout(() => {
      readTimers.delete(peer);
      void api.markDmRead(peer).catch(() => {});
    }, 1_200),
  );
}

/** Reasons for reporting one message: the same quick list as a room line, the ad reason first (lib/line-report). */
export const MESSAGE_REPORT_REASONS = LINE_REPORT_REASONS;
/**
 * Reports one message from a real person to the moderators (POST /api/report, type 'message'). The server keeps its
 * own copy of the message, so `note` is only what the reporter wrote.
 */
export async function reportDm(sid: number, reason: string, note?: string, photos: readonly PickedImage[] = []) {
  // Screenshots first (lib/live/account), then the report; the server copies the chat around the message itself.
  const { uploadReportPhotos } = await import('@/lib/live/account');
  await api.apiRequest('POST', '/api/report', dmReportBody(sid, reason, note, await uploadReportPhotos(photos)));
}
