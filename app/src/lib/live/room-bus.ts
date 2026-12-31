// Live room bus (lib/live): what the voice connection (lib/livekit-engine) knows about the other phones in the
// room, for the room screen. Kept apart from LiveKit itself so the room screen and the tests don't load it.
//
//  - peers: everyone else connected to the room's voice, with the mic they sit on (their own `seat` participant
//    attribute: set by their phone, or by the server when the owner or an admin moves them), whether their mic
//    is on (their LiveKit microphone track, muted when they switch it off), whether they are talking right now and
//    when they came in (the voice server's clock, as my own join time is): who came in after me is an entrance,
//    the people already inside when I came are not;
//  - signals: small messages inside the room. They are not stored anywhere: whoever is in the room sees them, a
//    later joiner doesn't. The phones send each other chat lines, the emoji over their own seat, a Hamle
//    (lib/room-moves: a kiss or a punch to the next mic, the dice, Taş Kağıt Makas) and the free Hareketli reactions. A gift is announced by the server after it is paid (server/api/gifts.mjs, LiveKit
//    SendData: a packet with no sending participant), so no phone can fake one; a gift packet from a phone is
//    dropped. A paid Hareketli is announced the same way (server/api/room-fx.mjs: 'fx'); the room screen plays a
//    phone's own 'anim' only when its catalog says that animation is free. The server also says when a PK starts or is cancelled
//    (server/api/pk.mjs): only "read the PK again", which lib/live/pk does; and when a mic invite was sent
//    or answered, or the room poll changed (server/api/room-social.mjs): "read it again" (lib/live/room-social); what
//    happened to the Patron koltuğu (server/api/boss-seat.mjs: who sat, took it, whose time ended), for the chat;
//    and that the room closed for lack of staff (server/api/room-autoclose.mjs: parseServerClosed, which the voice
//    engine turns into the session's end with its reason), and before it that the room will close (onServerClosing); and
//    someone's new look (server/api/economy.mjs
//    announceLook: a frame worn or taken off, a new photo), with the look itself, which lib/live/looks keeps;
//  - the room's state the server keeps on LiveKit: the room metadata (server/api/rooms.mjs pushRoomMeta: locked
//    mics, the layout, the mic count, the mic queue and who waits in it, the room's music: server/api/music.mjs, its
//    Dans Pisti: server/api/dance.mjs, the shared YouTube screen: server/api/room-video.mjs),
//    which LiveKit hands every phone on join and on each change, and a seat the owner or an admin set for me (my
//    own `seat` attribute changed by the server).
import { useEffect, useRef, useSyncExternalStore } from 'react';

import { isSeatColorId, type SeatColorId } from '@/data/seat-colors';
import { beatMsOf, isBpm, parseDance, parseDanceNews, type Dance, type DanceNews } from '@/lib/dance-core';
import { parseGiftBatch, type GiftBatch } from '@/lib/gift-batch';
import type { Look } from '@/lib/live/looks';
import type { BossNews } from '@/lib/patron-seat';
import { parseMove, type Move } from '@/lib/room-moves';
import { parseDuet, type DuetSignal } from '@/lib/stage-emoji';
import { parseLuckyIcon } from '@/lib/lucky-art';
import { parseMarkNews, type MarkNews } from '@/lib/profile-marks';
import { noteChat, noteSpeaking } from '@/lib/room-activity-core';

/**
 * `joinedAt`: when they came into the room, on the voice server's clock (ms; 0 or missing: not known). `via`: whom
 * they came following (their voice token's attribute, server-checked; lib/follow-room).
 */
/**
 * dj: in DJ modu (the `dj` attribute, server/api/dj-live.mjs); a phone can write its own, so the room checks who may.
 * phone: their phone's sound goes to the room (Telefon sesi: the same attribute, "phone").
 * speaking: as reported; a kept list may be older, who talks now is getTalking.
 */
export type LivePeer = { identity: string; name: string; seat: number | null; speaking: boolean; micOn: boolean; joinedAt?: number; via?: string; dj?: boolean; phone?: boolean };
/** What one phone may send the others: a chat line, an emoji or sticker over its own seat, a free Hareketli. */
export type PeerSignal =
  | { t: 'chat'; text: string }
  | { t: 'react'; emoji: string }
  /** A Hamle (lib/room-moves): a kiss or a punch to the mic beside the sender's, the dice, Taş Kağıt Makas. */
  | ({ t: 'act' } & Move)
  | { t: 'anim'; animationId: string }
  /** A Sahne duet (lib/stage-emoji): started, answered, or paired by its starter. Older apps ignore it. */
  | ({ t: 'duet' } & DuetSignal)
  /** Soru-cevap: a listener's question, and the staff's pick (the room screen takes a pick only from its staff). */
  | { t: 'q'; id: string; text: string }
  | { t: 'qpick'; id: string }
  /**
   * "Odadan çık" (22 Nov 2026): the phone leaving on purpose says so just before it closes the voice connection, so
   * the others write "odadan ayrıldı" at once and, should they come back in a moment, see an entrance (their line and
   * their entry effect) instead of a dropped connection coming back. Older apps don't send it and ignore it.
   */
  | { t: 'bye' }
  /** Where the one on turn at a Fiske table holds the striker and how it is pulled (lib/tables/fiske). Older apps ignore it. */
  | ({ t: 'aim' } & Aim);
/** `x` the striker's place on their own line, `a` its direction (degrees), `p` its power (0: not pulled). */
export type Aim = { x: number; a: number; p: number };
/** A paid Hareketli the server announced (server/api/room-fx.mjs): `eventId` its room_animations row. */
export type FxSignal = { t: 'fx'; animationId: string; eventId: number };
/**
 * A gift the server announced: `from` and `to` are server user ids, `eventId` its gift_events row; `mark` what it did to
 * the receiver's profile photo (Profil izleri, lib/profile-marks), when it left or cleaned a mark; `batch` which send to
 * many people it is a piece of (lib/gift-batch; none from an older app).
 */
export type GiftSignal = { t: 'gift'; giftId: string; count: number; to: string[]; eventId: number; mark?: MarkNews; batch?: GiftBatch };
/**
 * A Şanslı send the server announced (server/api/lucky.mjs, only while Şanslı hediye is on): `count` of the package to
 * each of `to`; `best` the highest multiplier drawn and `bigWin` its reward when the room is told about it (0
 * otherwise). The name and emoji come along, so a phone that never opened the Şanslı shelf still draws it; `icon` the
 * package's own picture from the panel (null: none), `price` its price now.
 */
export type LuckySignal = { t: 'lucky'; giftId: string; name: string; emoji: string; count: number; to: string[]; eventId: number; best: number; bigWin: number; icon?: string | null; price?: number };
/** A Rütbe emoji the server checked and announced (server/api/rank-emoji.mjs): over the sender's mic, or a chat line. */
export type RankEmojiSignal = { t: 'rankEmoji'; id: string; seat: boolean };
export type RoomSignal = Exclude<PeerSignal, { t: 'aim' }> | GiftSignal | LuckySignal | FxSignal | RankEmojiSignal;
/** A gift of either kind, as the server announced it. */
export const isGift = (m: RoomSignal): m is GiftSignal | LuckySignal => m.t === 'gift' || m.t === 'lucky';

/** `send` is false when the voice connection isn't up and nothing went out. */
type Link = { setSeat: (seat: number | null) => void; send: (msg: PeerSignal) => boolean };
/**
 * What the server wrote in the room metadata besides the locks: the layout (null = classic grid), the classic
 * mic count (null = the level's most), whether the mic queue is on and who waits in it (server user ids, first
 * asked first). Null when the metadata has none of it (an older server, or nothing written yet).
 */
export type RoomState = {
  layoutId: string | null;
  micCount: number | null;
  micQueue: boolean;
  queue: string[];
  music: RoomMusic | null;
  /** The room's Dans Pisti while a ready-made song plays (server/api/dance.mjs); null: no floor (an older server too). */
  dance: Dance | null;
  video: RoomVideo | null;
  /** The empty mics' color (server/api/room-seat-color.mjs, data/seat-colors); null: none written (an older server). */
  seatColor: SeatColorId | null;
};
/**
 * A row of the room's playlist: `key` the row (the same track can be on the list twice), `by` who added it (server
 * user id), `artist` '' when the file's name gave none. `bpm` (and `beatMs`, where the first beat is): a ready-made song
 * of Dans Pisti, which goes round by itself.
 */
export type QueueTrack = { key: string; title: string; artist: string; url: string; seconds: number; by: string; byName: string; bpm?: number; beatMs?: number };
/** off: the list plays once; one: the playing track again and again; all: the list again from the top. */
export type MusicRepeat = 'off' | 'one' | 'all';
/**
 * The room's music (server/api/music.mjs): `tracks` play one after another from `startedAt` (server ms, pauses
 * taken out): the playing row first, then what follows it (round the list with repeat all, only itself with
 * repeat one); `pausedAt` is when it was paused (null: playing). Both null when nothing plays. `list` is the whole
 * playlist in its order, played rows included (the sheet shows it).
 * `volume`: how loud it is in the room (0–1), set by whoever runs the music; missing: 1.
 */
export type RoomMusic = { tracks: QueueTrack[]; startedAt: number | null; pausedAt: number | null; repeat: MusicRepeat; list: QueueTrack[]; volume?: number };
/** `meJoinedAt`: when this phone came into the room on this connection, on the voice server's clock (0: not yet). */
type Snapshot = { roomId: string | null; peers: LivePeer[]; meJoinedAt: number; lockedSeats: number[]; state: RoomState | null };

const EMPTY: Snapshot = { roomId: null, peers: [], meJoinedAt: 0, lockedSeats: [], state: null };
let snap: Snapshot = EMPTY;
/**
 * Who talks in that room now (server user ids; `me`: my own voice). Apart from `snap`: it changes several times a second,
 * and only the rings follow it (onTalking), not everything that reads the room's people.
 */
type Talking = { ids: string[]; me: boolean };
const SILENT: Talking = { ids: [], me: false };
let talk: Talking = SILENT;
const talkListeners = new Set<() => void>();
let link: Link | null = null;
const listeners = new Set<() => void>();
const signalListeners = new Set<(roomId: string, from: string, msg: RoomSignal) => void>();
const seatListeners = new Set<(roomId: string, seat: number | null) => void>();
const pkListeners = new Set<(roomId: string) => void>();
const roomListeners = new Set<(roomId: string) => void>();
/** Cilveli Mod changed (server/api/cilve.mjs): read it again. Sohbeti temizle: empty the room's chat. */
const cilveListeners = new Set<(roomId: string) => void>();
const chatClearListeners = new Set<(roomId: string, by: string | null) => void>();
/** Mikrofonda AFK (server/api/afk-seat-rules.mjs): 'warn' (minutes left) or 'moved', about `user` (a server id). */
export type AfkNews = { kind: 'warn' | 'moved'; user: string; left: number; until: number | null; again: boolean };
const afkListeners = new Set<(roomId: string, news: AfkNews) => void>();
/** The owner took the crowned mic 1 from `user`, who went to mic `seat` (null: the Balkon). */
export type OwnerSeatNews = { user: string; seat: number | null };
const ownerSeatListeners = new Set<(roomId: string, news: OwnerSeatNews) => void>();
const closingListeners = new Set<(roomId: string, minutes: number | null) => void>();
/** A bag packet: which bag, and whether it is the draw's (the bag was just drawn) rather than a new bag. */
/**
 * The room's rocket (server/api/room-rocket.mjs): a level launched, then who won what (a few words per prize, as the
 * server wrote them).
 */
export type RocketNews = { event: 'launch' | 'paid'; level: number; launch: number; winners: { user: string; name: string; prize: string; paid: boolean }[] };
const rocketListeners = new Set<(roomId: string, news: RocketNews) => void>();
/** A mic invite packet: who it is for and from (server user ids; null when several ended at once). */
export type InviteNews = { to: string | null; from: string | null };
const inviteListeners = new Set<(roomId: string, news: InviteNews) => void>();
const pollListeners = new Set<(roomId: string) => void>();
const tableListeners = new Set<(roomId: string, raw: unknown) => void>();
const aimListeners = new Set<(roomId: string, from: string, aim: Aim) => void>();
const bossListeners = new Set<(roomId: string, news: BossNews) => void>();
const lookListeners = new Set<(roomId: string, user: string, look: Look) => void>();
const coupleListeners = new Set<(roomId: string, couple: ServerCouple) => void>();
const danceListeners = new Set<(roomId: string, from: string, news: DanceNews) => void>();
// Gift announcements already shown (a reliable packet can come twice around a reconnect).
const seenGifts: number[] = [];
// The same for paid Hareketli (their own ids: a room_animations row, not a gift_events one).
const seenFx: number[] = [];

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

// --- Engine side ------------------------------------------------------------------------------------
/** The voice engine says how to set my mic attribute and send a signal (null when no LiveKit engine). */
export const bindLink = (l: Link | null) => void (link = l);

/**
 * Who is connected right now (my own talking indicator and join time included). `roomId` null = not in a room.
 * `meJoinedAt`: when I came in on this connection (voice server ms; 0 while connecting).
 */
export function reportPeers(roomId: string | null, peers: LivePeer[], meSpeaking = false, meJoinedAt = 0) {
  // Dinamik oda sıralaması: my seconds of speaking (lib/room-activity-core).
  noteSpeaking(roomId, meSpeaking);
  const ids = peers.filter((p) => p.speaking).map((p) => p.identity);
  const sameTalk = talk.me === meSpeaking && talk.ids.length === ids.length && talk.ids.every((u, i) => u === ids[i]);
  if (!sameTalk) talk = { ids, me: meSpeaking };
  const same =
    snap.roomId === roomId &&
    snap.meJoinedAt === meJoinedAt &&
    snap.peers.length === peers.length &&
    snap.peers.every(
      (p, i) =>
        p.identity === peers[i].identity &&
        p.seat === peers[i].seat &&
        p.micOn === peers[i].micOn &&
        p.name === peers[i].name &&
        p.joinedAt === peers[i].joinedAt &&
        p.via === peers[i].via &&
        !!p.dj === !!peers[i].dj &&
        !!p.phone === !!peers[i].phone,
    );
  // The same people: only the rings may have moved.
  if (same) {
    if (!sameTalk) talkListeners.forEach((l) => l());
    return;
  }
  // The locks belong to the room: a new list of people keeps them, another room starts without.
  const sameRoom = snap.roomId === roomId;
  snap = roomId ? { roomId, peers, meJoinedAt, lockedSeats: sameRoom ? snap.lockedSeats : [], state: sameRoom ? snap.state : null } : EMPTY;
  listeners.forEach((l) => l());
}

/** The room's LiveKit metadata changed (or we just joined): locked mics, layout, mic count, mic queue. */
export function reportRoomMeta(roomId: string, metadata: string | undefined) {
  const lockedSeats = parseRoomMeta(metadata);
  const state = parseRoomState(metadata);
  if (snap.roomId === roomId && snap.lockedSeats.join() === lockedSeats.join() && JSON.stringify(snap.state) === JSON.stringify(state)) return;
  if (snap.roomId !== roomId) talk = SILENT;
  snap = { ...(snap.roomId === roomId ? snap : { ...EMPTY, roomId }), lockedSeats, state };
  listeners.forEach((l) => l());
}

/** The rest of the metadata (RoomState); null unless `micQueue` is there (the server writes all of it at once). */
export function parseRoomState(metadata: string | undefined): RoomState | null {
  try {
    const m = JSON.parse(metadata || '{}') as Record<string, unknown> | null;
    if (!m || typeof m !== 'object' || typeof m.micQueue !== 'boolean') return null;
    const layoutId = typeof m.layoutId === 'string' && m.layoutId.length <= 40 ? m.layoutId : null;
    const micCount = Number.isInteger(m.micCount) && (m.micCount as number) >= 1 && (m.micCount as number) <= 99 ? (m.micCount as number) : null;
    const queue = Array.isArray(m.queue) ? [...new Set(m.queue.filter((x): x is string => typeof x === 'string' && !!x && x.length <= 64))].slice(0, 50) : [];
    return { layoutId, micCount, micQueue: m.micQueue, queue, music: parseMusic(m.music), dance: parseDance(m.dance), video: parseRoomVideo(m.video), seatColor: isSeatColorId(m.seatColor) ? m.seatColor : null };
  } catch {
    return null;
  }
}

const text = (v: unknown, max: number) => (typeof v === 'string' && v.length <= max ? v : null);
const stamp = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
/** Rows on a room's playlist (server/api/music.mjs LIST_MAX). */
export const LIST_MAX = 50;
const REPEATS: readonly MusicRepeat[] = ['off', 'one', 'all'];
function parseTracks(raw: unknown): QueueTrack[] {
  const out: QueueTrack[] = [];
  if (!Array.isArray(raw)) return out;
  for (const t of raw.slice(0, LIST_MAX) as Record<string, unknown>[]) {
    if (!t || typeof t !== 'object') continue;
    const key = text(t.key, 18);
    const title = text(t.title, 80);
    const url = text(t.url, 500);
    const seconds = Number.isInteger(t.seconds) && (t.seconds as number) >= 5 && (t.seconds as number) <= 1200 ? (t.seconds as number) : null;
    if (!key || !/^\d+$/.test(key) || !title || !url || !url.startsWith('https://') || !seconds) continue;
    out.push({ key, title, artist: text(t.artist, 80) ?? '', url, seconds, by: text(t.by, 64) ?? '', byName: text(t.byName, 80) ?? '', ...(isBpm(t.bpm) && { bpm: t.bpm, beatMs: beatMsOf(t.beatMs) }) });
  }
  return out;
}
/**
 * The music the server wrote (metadata or an API answer); null when there is none. Odd tracks are left out. The
 * list is built from `order` (every row's key) and the rows in `tracks` and `others`; a server from before the
 * playlist sends only `tracks`, which is then the list.
 */
export function parseMusic(raw: unknown): RoomMusic | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  if (!Array.isArray(m.tracks)) return null;
  const tracks = parseTracks(m.tracks);
  const startedAt = tracks.length ? stamp(m.startedAt) : null;
  const repeat = REPEATS.find((r) => r === m.repeat) ?? 'off';
  const byKey = new Map([...tracks, ...parseTracks(m.others)].map((t) => [t.key, t]));
  const order = Array.isArray(m.order) ? m.order.slice(0, LIST_MAX).filter((k): k is string => typeof k === 'string' && byKey.has(k)) : [];
  // Rows in tracks that order leaves out (it can't, but a list must show what plays) go at the end.
  const keys = [...new Set([...order, ...tracks.map((t) => t.key)])];
  const list = keys.map((k) => byKey.get(k)!);
  return { tracks, startedAt, pausedAt: startedAt === null ? null : stamp(m.pausedAt), repeat, list, ...(typeof m.volume === 'number' && m.volume >= 0 && m.volume < 100 && { volume: m.volume / 100 }) };
}

/** The shared YouTube screen (server/api/room-video.mjs, lib/live/room-video). */
/** The room's shared video as the server wrote it: `updatedAt` is on the server's clock (ms). */
export type RoomVideo = { videoId: string; status: 'playing' | 'paused'; position: number; updatedAt: number; by: string };

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
/** The video the server wrote (metadata or an API answer); null when there is none or it is odd. */
export function parseRoomVideo(raw: unknown): RoomVideo | null {
  if (!raw || typeof raw !== 'object') return null;
  const v = raw as Record<string, unknown>;
  if (typeof v.videoId !== 'string' || !VIDEO_ID.test(v.videoId) || (v.status !== 'playing' && v.status !== 'paused')) return null;
  const position = typeof v.position === 'number' && Number.isFinite(v.position) && v.position >= 0 ? v.position : 0;
  const updatedAt = typeof v.updatedAt === 'number' && Number.isFinite(v.updatedAt) && v.updatedAt > 0 ? v.updatedAt : 0;
  return { videoId: v.videoId, status: v.status, position, updatedAt, by: typeof v.by === 'string' ? v.by.slice(0, 64) : '' };
}

/** `{"lockedSeats":[2,5]}` → [2, 5]; mic 0 is the owner's and never locked; anything else → none. */
export function parseRoomMeta(metadata: string | undefined): number[] {
  try {
    const m = JSON.parse(metadata || '{}') as { lockedSeats?: unknown };
    if (!Array.isArray(m?.lockedSeats)) return [];
    return [...new Set(m.lockedSeats.filter((x): x is number => Number.isInteger(x) && x >= 1 && x <= 99))].sort((a, b) => a - b);
  } catch {
    return [];
  }
}

/** The server moved me to another mic or took me off (my `seat` attribute, not written by this phone). */
export function reportServerSeat(roomId: string, seat: number | null) {
  seatListeners.forEach((l) => l(roomId, seat));
}

/**
 * A data packet in the room. `from` is the phone that sent it, or null when the server did: then only a paid
 * gift's announcement is taken (once per gift); from a phone only a chat line. Anything else is dropped here.
 */
export function reportSignal(roomId: string, from: string | null, raw: unknown) {
  if (from === null) {
    if (isServerPk(raw)) return pkListeners.forEach((l) => l(roomId));
    if (isServerRoom(raw)) return roomListeners.forEach((l) => l(roomId));
    // Cilveli Mod and Sohbeti temizle (server/api/cilve.mjs): only the server sends these, so no phone can fake them.
    if (isServerCilve(raw)) return cilveListeners.forEach((l) => l(roomId));
    // Mikrofonda AFK: only the server sends these (server/api/room-rank.mjs).
    const afk = parseAfk(raw);
    if (afk) return afkListeners.forEach((l) => l(roomId, afk));
    // The owner back on their crowned mic (server/api/rooms.mjs ownerBump, seat-settle.mjs).
    const bump = parseOwnerSeat(raw);
    if (bump) return ownerSeatListeners.forEach((l) => l(roomId, bump));
    // The room's staff are all away: it closes in so many minutes, or they are back (server/api/room-autoclose.mjs).
    const closing = parseServerClosing(raw);
    if (closing) return closingListeners.forEach((l) => l(roomId, closing.minutes));
    if (isServerChatClear(raw)) {
      const by = (raw as Record<string, unknown>).by;
      return chatClearListeners.forEach((l) => l(roomId, typeof by === 'string' && by.length <= 64 ? by : null));
    }
    // A mic invite was sent or answered, the room poll changed (server/api/room-social.mjs): read it again.
    if (isServerInvite(raw)) {
      const p = raw as Record<string, unknown>;
      const id = (v: unknown) => (typeof v === 'string' && v.length <= 64 ? v : null);
      const news: InviteNews = { to: id(p.to), from: id(p.from) };
      return inviteListeners.forEach((l) => l(roomId, news));
    }
    if (isServerPoll(raw)) return pollListeners.forEach((l) => l(roomId));
    // Oyun masası (server/api/tables.mjs): only the server sends these, so no phone can fake a card.
    if (isServerTable(raw)) return tableListeners.forEach((l) => l(roomId, raw));
    // The Patron koltuğu changed hands (server/api/boss-seat.mjs): a chat line; the room read follows its 'room' packet.
    const boss = parseServerBoss(raw);
    if (boss) return bossListeners.forEach((l) => l(roomId, boss));
    // Someone's look changed (server/api/economy.mjs announceLook): their mic and Balkon face are drawn with it now.
    const look = parseServerLook(raw);
    if (look) return lookListeners.forEach((l) => l(roomId, look.user, look.look));
    // Two partners came in together (server/api/relationship-room.mjs, İlişki Lv5): their joint entrance, once.
    const couple = parseServerCouple(raw);
    if (couple) return coupleListeners.forEach((l) => l(roomId, couple));
    // The room's rocket launched a level, or its prizes were paid (server/api/room-rocket.mjs): play it, read it again.
    const rocket = parseServerRocket(raw);
    if (rocket) return rocketListeners.forEach((l) => l(roomId, rocket));
    // A Rütbe emoji the server checked (only it sends these; a phone's own copy is dropped by the room).
    const rank = parseServerRankEmoji(raw);
    if (rank) return signalListeners.forEach((l) => l(roomId, rank.from, rank.msg));
    const fx = parseServerFx(raw);
    if (fx) {
      if (seenFx.includes(fx.msg.eventId)) return;
      seenFx.push(fx.msg.eventId);
      if (seenFx.length > 200) seenFx.shift();
      signalListeners.forEach((l) => l(roomId, fx.from, fx.msg));
      return;
    }
    const g = parseServerGift(raw) ?? parseServerLucky(raw);
    if (!g || seenGifts.includes(g.msg.eventId)) return;
    seenGifts.push(g.msg.eventId);
    if (seenGifts.length > 200) seenGifts.shift();
    // The floor it moved first (Dans Pisti): whoever sent it, on every phone alike.
    const dance = parseDanceNews((raw as Record<string, unknown>).dance);
    if (dance) danceListeners.forEach((l) => l(roomId, g.from, dance));
    signalListeners.forEach((l) => l(roomId, g.from, g.msg));
    return;
  }
  const msg = parseSignal(raw);
  // Several a second, and only an open Fiske table has a use for it: it never reaches the room screen.
  if (msg?.t === 'aim') return aimListeners.forEach((l) => l(roomId, from, { x: msg.x, a: msg.a, p: msg.p }));
  if (msg) signalListeners.forEach((l) => l(roomId, from, msg));
}

/**
 * What a phone may send: a chat line, a seat emoji, a Hareketli id. A "gift" or a paid "fx" from a phone is never
 * shown (only the server announces those). Only the shape is checked here; the room screen shows a seat emoji only
 * from its own emoji and sticker lists, and an 'anim' only when its catalog says it is free.
 */
export function parseSignal(raw: unknown): PeerSignal | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  if (m.t === 'chat' && typeof m.text === 'string' && m.text.trim()) return { t: 'chat', text: m.text.slice(0, 300) };
  if (m.t === 'react' && typeof m.emoji === 'string' && m.emoji.trim() && m.emoji.length <= 40) return { t: 'react', emoji: m.emoji };
  if (m.t === 'anim' && typeof m.animationId === 'string' && /^[a-z0-9-]{1,40}$/.test(m.animationId)) return { t: 'anim', animationId: m.animationId };
  if (m.t === 'act') {
    const move = parseMove(m);
    return move ? { t: 'act', ...move } : null;
  }
  if (m.t === 'duet') {
    const d = parseDuet(m);
    return d ? { t: 'duet', ...d } : null;
  }
  const qid = typeof m.id === 'string' && /^[A-Za-z0-9_.-]{1,40}$/.test(m.id) ? m.id : null;
  if (m.t === 'q' && qid && typeof m.text === 'string' && m.text.trim()) return { t: 'q', id: qid, text: m.text.slice(0, 200) };
  if (m.t === 'qpick' && qid) return { t: 'qpick', id: qid };
  if (m.t === 'bye') return { t: 'bye' };
  const num = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && v >= lo && v <= hi;
  if (m.t === 'aim' && num(m.x, 0, 1000) && num(m.a, -360, 360) && num(m.p, 0, 100)) return { t: 'aim', x: m.x, a: m.a, p: m.p };
  return null;
}

/** The server's Rütbe emoji packet: `{ type: 'rankEmoji', id, from, seat }` (server/api/rank-emoji.mjs). */
export function parseServerRankEmoji(raw: unknown): { from: string; msg: RankEmojiSignal } | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  if (m.type !== 'rankEmoji' || typeof m.id !== 'string' || !/^[a-z0-9-]{1,40}$/.test(m.id) || typeof m.from !== 'string' || !m.from || m.from.length > 64) return null;
  return { from: m.from, msg: { t: 'rankEmoji', id: m.id, seat: m.seat === true } };
}

/** The server's paid Hareketli packet: `{ type: 'anim', animationId, from, eventId }` (server/api/room-fx.mjs). */
export function parseServerFx(raw: unknown): { from: string; msg: FxSignal } | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  if (m.type !== 'anim' || typeof m.animationId !== 'string' || !/^[a-z0-9-]{1,40}$/.test(m.animationId)) return null;
  if (typeof m.from !== 'string' || !m.from || !Number.isSafeInteger(m.eventId) || (m.eventId as number) <= 0) return null;
  return { from: m.from, msg: { t: 'fx', animationId: m.animationId, eventId: m.eventId as number } };
}

/** The server's gift packet: `{ type: 'gift', giftId, count, from, to, eventId, mark?, batch? }` (server/api/gifts.mjs). */
export function parseServerGift(raw: unknown): { from: string; msg: GiftSignal } | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  if (m.type !== 'gift' || typeof m.giftId !== 'string' || typeof m.from !== 'string' || typeof m.to !== 'string' || !m.from || !m.to) return null;
  if (!Number.isInteger(m.count) || (m.count as number) <= 0 || (m.count as number) > 10_000) return null;
  if (!Number.isSafeInteger(m.eventId) || (m.eventId as number) <= 0) return null;
  const mark = parseMarkNews(m.mark);
  const batch = parseGiftBatch(m.batch);
  return { from: m.from, msg: { t: 'gift', giftId: m.giftId.slice(0, 32), count: m.count as number, to: [m.to], eventId: m.eventId as number, ...(mark && { mark }), ...(batch && { batch }) } };
}

/** The server's Şanslı packet: `{ type: 'lucky', giftId, name, emoji, count, from, to: [ids], eventIds, best, bigWin, icon?, price? }`. */
export function parseServerLucky(raw: unknown): { from: string; msg: LuckySignal } | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  if (m.type !== 'lucky' || typeof m.giftId !== 'string' || typeof m.from !== 'string' || !m.from) return null;
  if (typeof m.name !== 'string' || typeof m.emoji !== 'string') return null;
  if (!Array.isArray(m.to) || !m.to.length || m.to.length > 20 || !m.to.every((t) => typeof t === 'string' && t)) return null;
  if (!Number.isInteger(m.count) || (m.count as number) <= 0 || (m.count as number) > 16_000) return null;
  const ids = Array.isArray(m.eventIds) ? m.eventIds : [];
  if (!ids.length || !ids.every((x) => Number.isSafeInteger(x) && (x as number) > 0)) return null;
  const n = (v: unknown) => (Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : 0);
  return {
    from: m.from,
    msg: {
      t: 'lucky',
      giftId: m.giftId.slice(0, 32),
      name: m.name.slice(0, 30),
      emoji: m.emoji.slice(0, 8),
      count: m.count as number,
      to: m.to as string[],
      eventId: ids[0] as number,
      best: n(m.best),
      bigWin: n(m.bigWin),
      // A malformed icon is none; a price only when it is one.
      ...('icon' in m ? { icon: parseLuckyIcon(m.icon) } : {}),
      ...(n(m.price) > 0 ? { price: n(m.price) } : {}),
    },
  };
}

/** The server's PK packet: a PK started or was cancelled in the room (server/api/pk.mjs); read it from the server. */
export const isServerPk = (raw: unknown) => !!raw && typeof raw === 'object' && (raw as Record<string, unknown>).type === 'pk';
/** The server's room packet: the room's level, mics or layout changed (server/api/rooms.mjs, gifts.mjs, admin.mjs);
 *  read the room from the server. */
export const isServerRoom = (raw: unknown) => !!raw && typeof raw === 'object' && (raw as Record<string, unknown>).type === 'room';
/** The server's Cilveli Mod packet: the mode, a reset or the values changed; read them again. */
export const isServerCilve = (raw: unknown) => !!raw && typeof raw === 'object' && (raw as Record<string, unknown>).type === 'cilve';
/** The server's Sohbeti temizle packet: the room's staff cleared the chat for everyone. */
export const isServerChatClear = (raw: unknown) => !!raw && typeof raw === 'object' && (raw as Record<string, unknown>).type === 'chatClear';
/** The server's Mikrofonda AFK packets ({ type: 'afkWarn', user, left } / { type: 'afkSeat', user }); null for anything else. */
export function parseAfk(raw: unknown): AfkNews | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  if ((p.type !== 'afkWarn' && p.type !== 'afkSeat') || typeof p.user !== 'string' || !p.user || p.user.length > 64) return null;
  const left = typeof p.left === 'number' && Number.isFinite(p.left) ? Math.min(60, Math.max(1, Math.round(p.left))) : 5;
  const until = typeof p.until === 'number' && Number.isFinite(p.until) && p.until > 0 ? p.until : null;
  return { kind: p.type === 'afkWarn' ? 'warn' : 'moved', user: p.user, left, until, again: p.again === true };
}
/** The server's { type: 'ownerSeat', user, seat } packet (lib/crown-seat); null for anything else. */
export function parseOwnerSeat(raw: unknown): OwnerSeatNews | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  if (p.type !== 'ownerSeat' || typeof p.user !== 'string' || !p.user || p.user.length > 64) return null;
  const seat = typeof p.seat === 'number' && Number.isSafeInteger(p.seat) && p.seat >= 1 && p.seat <= 99 ? p.seat : null;
  return { user: p.user, seat };
}
/** The owner took the crowned mic 1 in this room; returns the unsubscribe. */
export function onServerOwnerSeat(roomId: string, fn: (news: OwnerSeatNews) => void) {
  const l = (r: string, n: OwnerSeatNews) => r === roomId && fn(n);
  ownerSeatListeners.add(l);
  return () => void ownerSeatListeners.delete(l);
}
/** Mikrofonda AFK news in this room; returns the unsubscribe. */
export function onServerAfk(roomId: string, fn: (news: AfkNews) => void) {
  const l = (r: string, n: AfkNews) => r === roomId && fn(n);
  afkListeners.add(l);
  return () => void afkListeners.delete(l);
}

/** The server's rocket packet (server/api/room-rocket.mjs launchRockets / announcePaid); null for anything else. */
export function parseServerRocket(raw: unknown): RocketNews | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  if (p.type !== 'rocket' || (p.event !== 'launch' && p.event !== 'paid')) return null;
  const level = typeof p.level === 'number' && Number.isSafeInteger(p.level) && p.level >= 1 && p.level <= 5 ? p.level : null;
  const launch = typeof p.launch === 'number' && Number.isSafeInteger(p.launch) && p.launch > 0 ? p.launch : null;
  if (level === null || launch === null) return null;
  const text = (v: unknown, max: number) => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : null);
  const winners = (Array.isArray(p.winners) ? p.winners.slice(0, 20) : []).flatMap((w) => {
    const o = (w && typeof w === 'object' ? w : {}) as Record<string, unknown>;
    const user = text(o.user, 64);
    const prize = text(o.prize, 80);
    return user && prize ? [{ user, name: text(o.name, 40) ?? 'Üye', prize, paid: o.paid !== false }] : [];
  });
  return { event: p.event, level, launch, winners };
}

/** The server's mic invite packet (server/api/room-social.mjs): an invite in the room was sent or answered. */
export const isServerInvite = (raw: unknown) => !!raw && typeof raw === 'object' && (raw as Record<string, unknown>).type === 'invite';
/** The server's poll packet (server/api/room-social.mjs): the room's poll started, got votes or ended. */
export const isServerPoll = (raw: unknown) => !!raw && typeof raw === 'object' && (raw as Record<string, unknown>).type === 'poll';

/** The server's game table packet (server/api/tables.mjs); lib/tables/view reads it. */
export const isServerTable = (raw: unknown) => !!raw && typeof raw === 'object' && (raw as Record<string, unknown>).type === 'gtable';

const BOSS_EVENTS: readonly BossNews['event'][] = ['sat', 'took', 'expired', 'left', 'removed', 'mode'];
/** The server's Patron koltuğu packet: `{ type: 'boss', event, user, name, mode? }` (server/api/boss-seat.mjs). */
export function parseServerBoss(raw: unknown): BossNews | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  if (m.type !== 'boss' || !BOSS_EVENTS.includes(m.event as BossNews['event'])) return null;
  const str = (v: unknown, max: number) => (typeof v === 'string' && v && v.length <= max ? v : null);
  const mode = m.mode === 'auto' || m.mode === 'invite' || m.mode === 'off' ? m.mode : null;
  return { event: m.event as BossNews['event'], user: str(m.user, 64), name: str(m.name, 80), mode };
}

/**
 * The server's look packet: `{ type: 'look', user, look }` (server/api/economy.mjs announceLook), the look as GET
 * /api/looks answers it. Each worn item is an id or null; an odd field is left out rather than taken.
 */
export function parseServerLook(raw: unknown): { user: string; look: Look } | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  if (m.type !== 'look' || typeof m.user !== 'string' || !/^[0-9a-f-]{36}$/i.test(m.user) || !m.look || typeof m.look !== 'object') return null;
  const l = m.look as Record<string, unknown>;
  const id = (v: unknown) => (typeof v === 'string' && /^[A-Za-z0-9_.-]{1,40}$/.test(v) ? v : null);
  const look: Look = {
    frame: id(l.frame),
    entry: id(l.entry),
    ride: id(l.ride),
    bubble: id(l.bubble),
    specialId: id(l.specialId),
    micfx: id(l.micfx),
    wave: id(l.wave),
    noble: Number.isInteger(l.noble) ? (l.noble as number) : null,
    vipLevel: Number.isInteger(l.vipLevel) && (l.vipLevel as number) >= 0 ? (l.vipLevel as number) : 0,
    gender: l.gender === 'Kadın' || l.gender === 'Erkek' ? l.gender : null,
    ...(l.birthday === true ? { birthday: true } : {}),
    ...(l.sub === true ? { sub: true } : {}),
  };
  // A photo only as an https address (as the server keeps it); none (null) when they took theirs off.
  if (l.avatarUrl === null || (typeof l.avatarUrl === 'string' && /^https:\/\/\S{1,490}$/.test(l.avatarUrl))) look.avatarUrl = l.avatarUrl;
  return { user: m.user, look };
}

/**
 * The server's notice that the room closed because its owner and admins were away (server/api/room-autoclose.mjs:
 * `{ type: 'closed', reason: 'no_staff', minutes }`) or because its agency was closed ('agency_closed': nobody opens it
 * again), as the words the ended session shows; null for anything else.
 */
export function parseServerClosed(raw: unknown): { title: string; body: string } | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  if (m.type !== 'closed') return null;
  if (m.reason === 'agency_closed') return { title: 'Oda kapandı', body: 'Bu odanın ajansı kapandığı için oda kapandı.' };
  if (m.reason !== 'no_staff') return null;
  const minutes = Number.isInteger(m.minutes) && (m.minutes as number) > 0 && (m.minutes as number) <= 600 ? (m.minutes as number) : null;
  return {
    title: 'Oda kapandı',
    body: `Odada ${minutes ? `${minutes} dakikadır ` : ''}oda sahibi ya da yönetici yoktu, bu yüzden oda kapandı. Yetkilisi gelince oda yeniden açılır.`,
  };
}

/**
 * The server's notice that the room closes in `minutes` because its owner and admins are away, or that it stays open
 * because one came back (minutes null): server/api/room-autoclose.mjs `{ type: 'closing', minutes }`; null for anything else.
 */
export function parseServerClosing(raw: unknown): { minutes: number | null } | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  if (m.type !== 'closing') return null;
  if (m.minutes === null) return { minutes: null };
  return Number.isInteger(m.minutes) && (m.minutes as number) > 0 && (m.minutes as number) <= 600 ? { minutes: m.minutes as number } : null;
}
/** Its line in the room's chat (owners' words, 24 Dec 2026). */
export const closingLine = (minutes: number | null) => (minutes === null ? '✅ Yönetici geldi, oda açık kalıyor' : `⏳ Ses odası ${minutes} dk sonra kapanacaktır`);
/** The server says this room closes in so many minutes (null: it stays open after all); returns the unsubscribe. */
export function onServerClosing(roomId: string, fn: (minutes: number | null) => void) {
  const l = (r: string, minutes: number | null) => r === roomId && fn(minutes);
  closingListeners.add(l);
  return () => void closingListeners.delete(l);
}

/** "3" → 3; anything else (no attribute, "") → not on a mic. */
export const parseSeat = (v: string | undefined) => (v && /^\d{1,2}$/.test(v) ? Number(v) : null);

// --- Room screen side -------------------------------------------------------------------------------
/** What the voice connection shows of this room right now (empty while connecting or in another room). */
export const getLivePeers = (roomId: string): Snapshot => (snap.roomId === roomId ? snap : EMPTY);
/** Who talks in this room now (server user ids; `me`: my own voice). */
export const getTalking = (roomId: string): Talking => (snap.roomId === roomId ? talk : SILENT);
/** Someone started or stopped talking while the people stayed the same (a new list of people tells useLivePeers). */
export function onTalking(fn: () => void) {
  talkListeners.add(fn);
  return () => void talkListeners.delete(fn);
}
/** The other phones in this room's voice connection and its locked mics, as a hook. */
export function useLivePeers(roomId: string): Snapshot {
  return useSyncExternalStore(
    subscribe,
    () => getLivePeers(roomId),
    () => EMPTY,
  );
}
/** Signals in this room (chat from the phones, gifts from the server); returns the unsubscribe. */
export function onSignal(roomId: string, fn: (from: string, msg: RoomSignal) => void) {
  const l = (r: string, from: string, msg: RoomSignal) => r === roomId && fn(from, msg);
  signalListeners.add(l);
  return () => void signalListeners.delete(l);
}
/** The server set my mic in this room (null = took me off); returns the unsubscribe. */
export function onServerSeat(roomId: string, fn: (seat: number | null) => void) {
  const l = (r: string, seat: number | null) => r === roomId && fn(seat);
  seatListeners.add(l);
  return () => void seatListeners.delete(l);
}
/** The server announced a PK change in this room (lib/live/pk reads it again); returns the unsubscribe. */
export function onServerPk(roomId: string, fn: () => void) {
  const l = (r: string) => r === roomId && fn();
  pkListeners.add(l);
  return () => void pkListeners.delete(l);
}
/** The server says this room's Cilveli Mod changed; returns the unsubscribe. */
export function onServerCilve(roomId: string, fn: () => void) {
  const l = (r: string) => r === roomId && fn();
  cilveListeners.add(l);
  return () => void cilveListeners.delete(l);
}
/** The room's staff cleared the chat for everyone (`by`: their server id); returns the unsubscribe. */
export function onServerChatClear(roomId: string, fn: (by: string | null) => void) {
  const l = (r: string, by: string | null) => r === roomId && fn(by);
  chatClearListeners.add(l);
  return () => void chatClearListeners.delete(l);
}
/** The server says this room changed (level, mics, layout); returns the unsubscribe. */
export function onServerRoom(roomId: string, fn: () => void) {
  const l = (r: string) => r === roomId && fn();
  roomListeners.add(l);
  return () => void roomListeners.delete(l);
}
/** The server says a bag was dropped in this room, or drawn (news.drawn); returns the unsubscribe. */
/** The server says this room's rocket launched a level, or paid its prizes; returns the unsubscribe. */
export function onServerRocket(roomId: string, fn: (news: RocketNews) => void) {
  const l = (r: string, news: RocketNews) => r === roomId && fn(news);
  rocketListeners.add(l);
  return () => void rocketListeners.delete(l);
}
/** The server says a mic invite in this room was sent or answered; returns the unsubscribe. */
export function onServerInvite(roomId: string, fn: (news: InviteNews) => void) {
  const l = (r: string, news: InviteNews) => r === roomId && fn(news);
  inviteListeners.add(l);
  return () => void inviteListeners.delete(l);
}
/** The server says the room's poll changed; returns the unsubscribe. */
export function onServerPoll(roomId: string, fn: () => void) {
  const l = (r: string) => r === roomId && fn();
  pollListeners.add(l);
  return () => void pollListeners.delete(l);
}
/** The server's packets of the room's game table; returns the unsubscribe. */
export function onServerTable(roomId: string, fn: (raw: unknown) => void) {
  const l = (r: string, raw: unknown) => {
    if (r === roomId) fn(raw);
  };
  tableListeners.add(l);
  return () => void tableListeners.delete(l);
}
/** How someone at the room's Fiske table is aiming (`from`: their server id); returns the unsubscribe. */
export function onAim(roomId: string, fn: (from: string, aim: Aim) => void) {
  const l = (r: string, from: string, aim: Aim) => {
    if (r === roomId) fn(from, aim);
  };
  aimListeners.add(l);
  return () => void aimListeners.delete(l);
}
/** The server says what happened to the room's Patron koltuğu; returns the unsubscribe. */
export function onServerBoss(roomId: string, fn: (news: BossNews) => void) {
  const l = (r: string, news: BossNews) => r === roomId && fn(news);
  bossListeners.add(l);
  return () => void bossListeners.delete(l);
}
/** Çift girişi: `{ type: 'couple', a, b, level }` (server ids, the relationship's Kalp Seviyesi). Anything else: null. */
export type ServerCouple = { a: string; b: string; level: number };
export function parseServerCouple(raw: unknown): ServerCouple | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  const uuid = (v: unknown) => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);
  if (m.type !== 'couple' || !uuid(m.a) || !uuid(m.b) || m.a === m.b || !Number.isInteger(m.level) || (m.level as number) < 1 || (m.level as number) > 20) return null;
  return { a: m.a as string, b: m.b as string, level: m.level as number };
}
/** Two partners came into this room together (the server's word); returns the unsubscribe. */
export function onServerCouple(roomId: string, fn: (couple: ServerCouple) => void) {
  const l = (r: string, c: ServerCouple) => r === roomId && fn(c);
  coupleListeners.add(l);
  return () => void coupleListeners.delete(l);
}
/** A gift moved this room's Dans Pisti (`from`: the sender's server id); returns the unsubscribe. */
export function onServerDance(roomId: string, fn: (from: string, news: DanceNews) => void) {
  const l = (r: string, from: string, news: DanceNews) => r === roomId && fn(from, news);
  danceListeners.add(l);
  return () => void danceListeners.delete(l);
}
/** The server says someone in this room looks different now (`user`: their server id); returns the unsubscribe. */
export function onServerLook(roomId: string, fn: (user: string, look: Look) => void) {
  const l = (r: string, user: string, look: Look) => r === roomId && fn(user, look);
  lookListeners.add(l);
  return () => void lookListeners.delete(l);
}
/** What the server says happened to the room's Patron koltuğu, while `on` (the room screen's chat line). */
export function useBossNews(roomId: string, on: boolean, fn: (news: BossNews) => void) {
  const cb = useRef(fn);
  useEffect(() => {
    cb.current = fn;
  });
  useEffect(() => (on ? onServerBoss(roomId, (news) => cb.current(news)) : undefined), [roomId, on]);
}
/** Shows the other phones which mic I sit on (null = Balkon). Kept across reconnects by the engine. */
export const publishSeat = (seat: number | null) => link?.setSeat(seat);
/** False when it could not go out (no voice connection yet, or it dropped). */
export const sendSignal = (msg: PeerSignal) => {
  // Dinamik oda sıralaması: a chat line I wrote (lib/room-activity-core).
  if (msg.t === 'chat') noteChat();
  return link?.send(msg) ?? false;
};

// --- Wire format ------------------------------------------------------------------------------------
// UTF-8 by hand: Turkish letters must survive, and not every phone JavaScript engine has TextEncoder/TextDecoder.
export function encodeSignal(msg: RoomSignal | PeerSignal) {
  const s = JSON.stringify(msg);
  const out: number[] = [];
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return new Uint8Array(out);
}
// A broken or hostile packet (bad bytes, a code point out of range) gives null instead of throwing in the room.
export function decodeSignal(bytes: Uint8Array): unknown {
  try {
    let s = '';
    for (let i = 0; i < bytes.length; ) {
      const b = bytes[i++];
      let c: number;
      if (b < 0x80) c = b;
      else if (b < 0xe0) c = ((b & 31) << 6) | (bytes[i++] & 63);
      else if (b < 0xf0) c = ((b & 15) << 12) | ((bytes[i++] & 63) << 6) | (bytes[i++] & 63);
      else c = ((b & 7) << 18) | ((bytes[i++] & 63) << 12) | ((bytes[i++] & 63) << 6) | (bytes[i++] & 63);
      s += String.fromCodePoint(c);
    }
    return JSON.parse(s);
  } catch {
    return null;
  }
}
