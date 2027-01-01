// 1v1 on the server (server/api/one-on-one.mjs): what two people can do together (message price, heart level,
// which calls are open), voice and video calls, and Eşleşme. The server decides and charges everything; the
// phone only shows its answers.
//
// The open call is one module-level store (useCall), so the incoming call card (components/incoming-call) and the
// call and Eşleşme screens read the same thing. While a call is open it is beaten every few seconds (the server
// ends a call nobody hears from); otherwise GET /api/calls/current is read now and then, so a call that rings
// while the app is open shows at once. The same read brings Hemen Tanış's cards (useRing): a man who waits for somebody to join.
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import * as api from '@/lib/api';
import type { CallGifts } from '@/lib/call-gifts';
import { liveCalls, once, refreshWallet, rememberUser, toLocal } from '@/lib/live';
import { noteCut } from '@/lib/live/call-ready';
import { holdCall } from '@/lib/live/call-session';
import { lineOpen, onLine } from '@/lib/live/live-line';
import { firstRing, readRings, type MatchRing } from '@/lib/live/match-ring';
import { getSession } from '@/lib/room-session';
import { callCheckMs, callReadDue } from '@/lib/live/pace';

export type CallMode = 'voice' | 'video';
export type CallStatus = 'ringing' | 'live' | 'ended' | 'missed' | 'declined' | 'cancelled';
export type CallView = {
  id: number;
  kind: 'call' | 'match';
  mode: CallMode;
  status: CallStatus;
  endReason: string | null;
  incoming: boolean;
  other: { id: string; name: string; avatarUrl: string | null };
  iPay: boolean;
  iEarn: boolean;
  price: number;
  free: boolean;
  maxSeconds: number | null;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
  minutes: number;
  coins: number;
  serverNow: string;
  /** Gifts during the call (the beat's answer; missing from an older server and before the call went live). */
  gifts?: CallGifts;
};
/** My free calls with someone nobody earns from (server one-on-one.mjs callRightsOf): 24 hours, `seconds` each. */
export type CallRights = { total: number; left: number; seconds: number; nextAt: string | null };
/** One kind of call to them: open or not and why, its price a minute, whether I'd pay it, my free calls if any.
 *  `iPay` and `free` are missing from an older server. */
export type CallGate = { open: boolean; price: number; why: string | null; iPay?: boolean; free?: CallRights | null };
export type Pair = {
  streamer: boolean;
  meStreamer: boolean;
  mutual: boolean;
  iPay: boolean;
  dmPrice: number;
  heart: { points: number; level: number; next: number | null; floor: number; voiceAt: number; videoAt: number; photoAt?: number };
  calls: { voice: CallGate; video: CallGate };
  /** A photo in the chat (server one-on-one.mjs): with a streamer from a heart level, else on a mutual follow. Missing from an older server. */
  photo?: { open: boolean; why: string | null };
  /** Ücretli fotoğraf: its price when I (a streamer) may send one to this person; 0 or missing (an older server): none. */
  paidPhoto?: number;
  /** Sesli mesaj (17 Dec 2026 servers): the microphone shows while open; a recording stops at `seconds`. Missing (an older server): none. */
  voice?: { open: boolean; seconds: number };
};
/** `can`: Hemen Tanış is open to me (a gender chosen, a woman checked). Missing from an older server. */
export type MatchRights = { can?: boolean; streamer: boolean; free: number; freeLeft: number; nextFreeAt: string | null; seconds: number; price: { voice: number; video: number } };
export type MatchAnswer = { state: 'idle' | 'waiting' | 'matched'; mode?: CallMode | null; call: CallView | null; rights: MatchRights; /** Nobody joined in 40 seconds: out of the queue, nothing paid. */ nobody?: boolean; /** A waiting streamer's 40 seconds of cards are over; she waits on. */ quiet?: boolean };

export { liveCalls };

export const isOpen = (c: CallView | null | undefined): boolean => !!c && (c.status === 'ringing' || c.status === 'live');

// --- Pair ----------------------------------------------------------------------------------------------------
export async function loadPair(peer: string) {
  return (await api.apiRequest<{ pair: Pair }>('GET', `/api/one-on-one?with=${encodeURIComponent(peer)}`)).pair;
}

// --- The open call -------------------------------------------------------------------------------------------
let current: CallView | null = null;
// The call I hung up while the server hasn't heard it yet (no connection just then): its voice is left at once, it is
// no longer beaten, and every look at it asks for the end again until the server answers.
let ending: number | null = null;
// The server's clock minus this phone's, from the last answer (a call's timer counts on the server's time).
let offset = 0;
const listeners = new Set<() => void>();
function put(c: CallView | null) {
  if (c) {
    offset = Date.parse(c.serverNow) - Date.now();
    rememberUser(c.other);
  }
  const was = current;
  current = c;
  // Cut for my coins: "Jetonun hazır" may follow once I have some (lib/live/call-ready).
  if (c && !isOpen(c)) noteCut(c);
  if (ending !== null && !(c?.id === ending && isOpen(c))) ending = null;
  // Money moved (a minute or a match charged): the wallet follows.
  if (c && was && c.id === was.id && c.coins !== was.coins && c.iPay) void refreshWallet().catch(() => {});
  // Free again: somebody may be waiting for me to join (Hemen Tanış's card), so the next look reads.
  if (isOpen(was) && !isOpen(c)) lastRead = -Infinity;
  listeners.forEach((l) => l());
  schedule();
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const useCall = () => useSyncExternalStore(subscribe, () => current, () => current);
export const currentCall = () => current;
/**
 * Whether call `id` is the open call and live right now. A media token asked for while it was live can come back after
 * its end (the end's leave then found nothing to leave): joining with it would hold this phone in an empty call.
 */
export const stillLive = (id: number) => current?.id === id && current.status === 'live' && ending !== id;
/** The call that is ending (I hung up, the server's answer isn't here yet), else null. */
export const useEnding = () => useSyncExternalStore(subscribe, () => ending, () => ending);
/** Seconds since the call went live, on the server's clock. */
export const liveSeconds = (c: Pick<CallView, 'startedAt'>) => (c.startedAt ? Math.max(0, Math.floor((Date.now() + offset - Date.parse(c.startedAt)) / 1000)) : 0);
/** The other person as this phone names them. */
export const otherId = (c: CallView) => toLocal(c.other.id);

let timer: ReturnType<typeof setTimeout> | undefined;
let watching = false;
let busy = false;
/** When the server was last asked, and this wait's random part (lib/live/pace). */
let lastRead = -Infinity;
let spread = Math.random();
function schedule() {
  clearTimeout(timer);
  if (!watching) return;
  timer = setTimeout(() => void tick(false), callCheckMs(isOpen(current)));
}
/** A tick asked for while one was running: run again right after it (the live line's news can't wait 6 s). */
let again = false;
async function tick(asked = true) {
  if (busy) {
    again = true;
    return;
  }
  if (!watching) return schedule();
  // In the background nothing rings on screen; an open call keeps beating so it isn't ended as lost. With nothing
  // open the live line says at once when a call rings for me, so the timer reads only about once a minute then;
  // without the line every 6 s (lib/live/pace callReadDue). An ask (the line, the app coming back) reads now.
  const open = isOpen(current);
  const active = AppState.currentState === 'active';
  if (!active && !open) return schedule();
  if (!asked && !callReadDue({ open, active, lineOpen: lineOpen() }, Date.now() - lastRead, spread)) return schedule();
  lastRead = Date.now();
  spread = Math.random();
  busy = true;
  try {
    if (current && ending === current.id) await endCall(current.id);
    else if (current && isOpen(current)) put((await api.apiRequest<{ call: CallView }>('POST', '/api/calls/beat', { id: current.id })).call);
    else {
      // Nothing open: a call that rings now shows (an ended one this phone still shows stays until dismissed).
      const r = await api.apiRequest<{ call: CallView | null; rings?: unknown }>('GET', current1v1());
      if (r.call) put(r.call);
      takeRings(r.rings);
    }
  } catch {
    // No connection: the next tick asks again.
  } finally {
    busy = false;
    if (again) {
      again = false;
      void tick();
    } else schedule();
  }
}

// --- Hemen Tanış's card --------------------------------------------------------------------------------------
/**
 * My open call, and who waits for somebody to join (server/api/match-rings.mjs; an older server sends none). `meet`: a
 * streamer's card may come to me, a man; not asked for while I'm in a room, small or not.
 */
const current1v1 = () => `/api/calls/current?rings=1${getSession().session ? '' : '&meet=1'}`;
let rings: MatchRing[] = [];
let shownRing: MatchRing | null = null;
/** Cards I declined, or that ended before my press: never again on this phone. */
const goneRings = new Set<number>();
let ringTimer: ReturnType<typeof setTimeout> | undefined;
/** I pressed "Katıl" and the answer never came: the match may be on (the card's component opens it once it is read). */
let pressed = false;
function showRing() {
  clearTimeout(ringTimer);
  const next = firstRing(rings, goneRings, Date.now());
  // Its time is over on this phone too, with no news from the server.
  if (next) ringTimer = setTimeout(showRing, next.endsAt - Date.now() + 20);
  if (next?.id === shownRing?.id && next?.cost?.price === shownRing?.cost?.price) return;
  shownRing = next;
  listeners.forEach((l) => l());
}
function takeRings(v: unknown) {
  rings = readRings(v, Date.now());
  showRing();
}
export const currentRing = () => shownRing;
export const useRing = () => useSyncExternalStore(subscribe, currentRing, currentRing);
export const pressedRing = () => pressed;
/** I declined the card, or its match is somebody else's. */
export function dropRing(id: number) {
  goneRings.add(id);
  showRing();
}
/**
 * "Katıl": the match with the one behind the card, if I was the first. `price`: what a man's card said a minute costs
 * (another one now is refused, nothing is paid, and the card stays with the new one). `hold`: the call screen shows it, as a call I
 * answered (CallHost joins its voice, going back makes it small); not on the Hemen Tanış screen, which shows its own.
 * Refused, the card goes and the server's sentence comes back; with no connection it stays, and the same press again
 * gives the same match.
 */
export async function acceptRing(id: number, hold: boolean, price?: number) {
  pressed = true;
  try {
    const r = await api.apiRequest<{ call: CallView }>('POST', '/api/match/accept', { ring: id, ...(price !== undefined && { price }) });
    pressed = false;
    if (hold) holdCall({ id: r.call.id, peer: toLocal(r.call.other.id) });
    put(r.call);
    dropRing(id);
    return r.call;
  } catch (e) {
    if (e instanceof api.ApiError && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429) {
      pressed = false;
      const now = api.movedPrice(e);
      if (now) {
        rings = rings.map((r) => (r.id === id ? { ...r, cost: { price: now } } : r));
        showRing();
      } else dropRing(id);
    } else void tick();
    throw e;
  }
}
/** The match my lost press made is on its screen. */
export const ringOpened = () => void (pressed = false);

/** Starts reading the open call (components/incoming-call, once signed in). Returns the stop. */
export function watchCalls() {
  watching = true;
  void tick();
  // Back in the app (a push about a call opened it): ask at once.
  // Away from it no card is kept: the one still waiting is read again.
  const sub = AppState.addEventListener('change', (s) => {
    if (s === 'active') void tick();
    else if (s === 'background') takeRings([]);
  });
  // The live line: a call ringing for me, answered, declined or ended shows within a second.
  const off = onLine((e) => {
    if (e.type === 'match_ring' && e.on === false) {
      // Somebody joined him, or he left: the card goes at once.
      rings = rings.filter((r) => r.id !== e.ring);
      showRing();
    } else if (e.type === 'call' || e.type === 'match_ring' || e.type === 'reconnected') void tick();
  });
  return () => {
    watching = false;
    clearTimeout(timer);
    takeRings([]);
    sub.remove();
    off();
  };
}
/** Asks about the open call now, not at the next beat (a free call's time just ran out on this phone). */
export const beatNow = () => void tick();
/** Reads the open call now (a screen that just opened). */
export async function refreshCall() {
  const r = await api.apiRequest<{ call: CallView | null; rings?: unknown }>('GET', current1v1());
  put(r.call);
  takeRings(r.rings);
  return r.call;
}
/** A call this screen is done with stops showing (the ended call stays only until it is dismissed). */
export const dismissCall = (id: number) => current?.id === id && !isOpen(current) && put(null);

/**
 * Calls `to` (my answer: the ringing call). A short balance or a locked gate comes back as an ApiError. `price`: what a
 * minute costs me as the screen showed it (lib/call-link myMinutePrice); another price now is a 409 price_changed and
 * nothing rings. None sends none, as older apps do. `cancelled` says whether the screen's "İptal" came while the call
 * was being placed: then it is cancelled the moment it exists (the server gives a free call's right back and writes
 * the missed-call line) and null comes back. If that cancel can't reach the server, the call comes back as usual, to be
 * shown small where it can be hung up.
 */
export async function startCall(to: string, mode: CallMode, price?: number, cancelled?: () => boolean): Promise<CallView | null> {
  const r = await once(`call:${to}:${mode}`, (ref) => api.apiRequest<{ call: CallView }>('POST', '/api/calls', { to, mode, ref, ...(price !== undefined && { price }) }));
  if (cancelled?.()) {
    try {
      dismissCall((await hangUp(r.call.id)).id);
      return null;
    } catch {
      // No connection: it rings on, shown small.
    }
  }
  put(r.call);
  return r.call;
}
/** Answers an incoming call: the call and the media token (null when my answer found the caller out of coins). */
export async function answerCall(id: number) {
  const r = await api.apiRequest<{ call: CallView; token: string | null }>('POST', '/api/calls/answer', { id });
  put(r.call);
  return r;
}
/** The media token of a live call (the caller, once answered; a match). */
export async function callToken(id: number) {
  return (await api.apiRequest<{ token: string }>('POST', '/api/calls/join', { id })).token;
}
/** Hangs up, declines or cancels. */
export async function hangUp(id: number) {
  const r = await api.apiRequest<{ call: CallView }>('POST', '/api/calls/end', { id });
  put(r.call);
  void refreshWallet().catch(() => {});
  return r.call;
}

/**
 * The red button: the call is over for this phone right away (useEnding), whatever the connection. An end that didn't
 * reach the server is asked for again at every look at the call (tick), so a hang-up in a tunnel doesn't leave the
 * minutes running. False: the server hasn't answered yet (or refused; then the call shows as it is).
 */
export async function endCall(id: number): Promise<boolean> {
  if (ending !== id) {
    ending = id;
    listeners.forEach((l) => l());
  }
  try {
    await hangUp(id);
    return true;
  } catch (e) {
    const said = e instanceof api.ApiError && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429;
    if (said && ending === id) {
      ending = null;
      listeners.forEach((l) => l());
    }
    schedule();
    return false;
  }
}

// --- Eşleşme -------------------------------------------------------------------------------------------------
function matchPut(r: MatchAnswer) {
  if (r.call) put(r.call);
  return r;
}
export const joinMatch = async (mode: CallMode) => matchPut(await api.apiRequest<MatchAnswer>('POST', '/api/match/join', { mode }));
/** `ring`: this app says "Şu an müsait kimse yok" when nobody joined (`nobody`); an older one waits on without it. */
export const matchState = async () => matchPut(await api.apiRequest<MatchAnswer>('POST', '/api/match/state', { ring: true }));
/** "Başka biriyle tanış" after my call to them: they didn't answer or declined, and Hemen Tanış is open to me. */
export const offersMatch = (c: CallView, rights: MatchRights | null) => c.kind === 'call' && !c.incoming && (c.status === 'missed' || c.status === 'declined') && rights?.can === true;
export const leaveMatch = async () => matchPut(await api.apiRequest<MatchAnswer>('POST', '/api/match/leave', {}));

/** Hangs up the open match an answer brought: a Hemen Tanış screen that is gone has no place to show it. */
async function endBrought(r: MatchAnswer) {
  const k = r.call;
  if (k?.kind === 'match' && isOpen(k)) dismissCall((await hangUp(k.id)).id);
}
/**
 * Out of the queue for good (the Hemen Tanış screen is gone). A match the leave's answer still brings (one the server
 * made a moment before, from a server that doesn't end those itself) is hung up: left alone it would go on with no
 * screen, this phone beating it unseen while its payer pays the minutes.
 */
export async function quitMatch() {
  await endBrought(await leaveMatch());
}
/** An answer that came back after the Hemen Tanış screen was gone: a match it brought ends, a wait it began is left. */
export async function dropMatchAnswer(r: MatchAnswer) {
  if (r.state === 'waiting') return quitMatch();
  await endBrought(r);
}

// --- Words ---------------------------------------------------------------------------------------------------
export const MODE_NAME: Record<CallMode, string> = { voice: 'Sesli', video: 'Görüntülü' };

/** Ended for the payer's coins (or none to begin with). */
export const outOfCoins = (c: Pick<CallView, 'status' | 'endReason'>) => c.status === 'ended' && c.endReason === 'coins';
/** Answered while the payer had no coins: the server ended it in the same moment, so nobody talked. */
export const neverBegan = (c: Pick<CallView, 'status' | 'endReason' | 'startedAt' | 'endedAt' | 'minutes'>) =>
  outOfCoins(c) && c.minutes === 0 && !!c.startedAt && !!c.endedAt && Date.parse(c.endedAt) - Date.parse(c.startedAt) < 1000;
/** The end screen's title: the other person, or that they called when their call never began for my coins. */
export const endTitle = (c: CallView) => (c.iPay && c.incoming && neverBegan(c) ? `${c.other.name} seni aradı` : c.other.name);

/** Why an ended call ended, for the end screen. */
export function endText(c: CallView): string {
  if (c.status === 'missed') return c.incoming ? 'Cevapsız arama' : 'Cevap yok';
  if (c.status === 'declined') return c.incoming ? 'Aramayı reddettin' : `${c.other.name} aramayı reddetti`;
  if (c.status === 'cancelled') return c.incoming ? `${c.other.name} aramayı iptal etti` : 'Arama iptal edildi';
  // A streamer reads nothing about "ücretsiz" (lib/live/match-words).
  if (c.endReason === 'time' && c.iEarn) return 'Görüşme süresi doldu';
  if (c.endReason === 'time') return c.kind === 'match' ? 'Ücretsiz eşleşme süresi doldu' : 'Ücretsiz arama süresi doldu';
  // The owners' words (31 Dec 2026); nothing about what was or wasn't charged.
  if (neverBegan(c)) return c.iPay ? 'Konuşmak için jeton yükle.' : 'Jetonu olmadığı için görüşme başlamadı';
  if (c.endReason === 'coins') return c.iPay ? 'Jetonun bittiği için görüşme bitti' : 'Karşı tarafın jetonu bittiği için görüşme bitti';
  // The payer's daily spending limit (server/api/spend-limit.mjs): private to them, so the other side isn't told why.
  if (c.endReason === 'limit') return c.iPay ? 'Günlük harcama limitin dolduğu için görüşme bitti' : 'Görüşme bitti';
  if (c.endReason === 'lost') return 'Bağlantı koptuğu için görüşme bitti';
  if (c.endReason === 'deleted') return 'Görüşme sona erdi';
  return 'Görüşme bitti';
}

/** A refusal from the server, in words the call screens show; `price`: a minute's price now, when it moved (nothing rang). */
export function refusal(e: unknown): { text: string; coins: boolean; price?: number; busy?: boolean } {
  if (e instanceof api.ApiError) {
    const code = e.data.code;
    if (code === 'insufficient' || code === 'reward_coins_only') return { text: code === 'insufficient' ? 'Yetersiz jeton. Jeton yükleyip tekrar dene.' : e.message, coins: true };
    const price = api.movedPrice(e);
    // `busy`: the person I called is in another call.
    return { text: e.message, coins: false, ...(price !== undefined && { price }), ...(code === 'busy' && { busy: true }) };
  }
  return { text: 'Bağlantı kurulamadı. İnternetini kontrol edip tekrar dene.', coins: false };
}
