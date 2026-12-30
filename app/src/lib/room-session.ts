// Live room session, independent of any screen. It owns which room the user is in, the voice connection
// (through lib/audio-engine), what the microphone is asked to do versus what it really sends, the audio
// output, interruptions, the app's foreground/background state and reconnection. Screens only render it:
// the full room and the mini card read the same session, so switching between them never reconnects.
//
// Leaving is explicit: only endRoom('left') (the "Odadan çık" choice) ends the membership. Minimizing, hiding
// the mini card, navigating, or the app going to the background never do.
import { useSyncExternalStore } from 'react';

import { createSimulatedEngine, type AudioEngine, type AudioRoute, type DjMode } from '@/lib/audio-engine';
import { wantVia } from '@/lib/follow-room';
import { isOnline } from '@/lib/room-presence';

export type SessionStatus = 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'ended';
export type EndReason = 'left' | 'switched' | 'kicked' | 'server' | 'denied';
/** `call_ended`: the outside call is over, but I am still in another app; my mic opens when I am back. */
export type Interruption = 'phone_call' | 'call_ended' | 'focus_loss' | null;
/** Why a microphone the user turned on isn't sending audio right now. */
export type MicBlock = 'not_seated' | 'sanctioned' | 'members_only' | 'mod_muted' | 'in_app_call' | 'permission' | 'phone_call' | 'call_ended' | 'focus_loss' | 'background' | 'connection' | null;

export type RoomSession = {
  roomId: string;
  via?: string;
  title: string;
  cover: string;
  startedAt: number;
  status: SessionStatus;
  endReason?: EndReason;
  /** The server's own words for an ended session (ör. "Oda kapandı", "Oda şifresi yanlış"). */
  endText?: string;
  /** The server's own explanation under them, when it gave one (a room closed for lack of staff). */
  endBody?: string;
  /** Opened again after the app was closed: the mic starts off. */
  recovered: boolean;
  /** Membership confirmed by the room (presence join succeeded). */
  joined: boolean;
  /** What the user asked for with the mic button. */
  micWant: boolean;
  seated: boolean;
  modMuted: boolean;
  /** The server took the mic (voice mute, lib/sanctions): LiveKit refuses to publish until it gives it back. */
  sanctionMuted: boolean;
  /** The room's mics are for its members and I am not one (nor muted): no right to speak then is the room's rule, not a mute. */
  micForMembers: boolean;
  /** The server took room chat (text mute): messages cannot go out over the voice connection. */
  sanctionChat: boolean;
  inAppCall: boolean;
  permission: 'granted' | 'denied';
  interruption: Interruption;
  route: AudioRoute;
  appState: 'active' | 'background';
  /** The engine can't run audio in the background, so audio is paused until the app is back. */
  audioSuspended: boolean;
  /** iPhone: I left the app with the room open; my mic is quiet until I am back (engine mutesAway). */
  micAway: boolean;
  /**
   * "Oda sesi" is off on this phone (the speaker button): the room's voices, music and sounds are silent here,
   * my own mic keeps going out. It belongs to this visit: minimizing or the app going to the background keep it,
   * a new visit (leaving, another room, the app opened again) starts with the sound on.
   */
  soundOff: boolean;
  reconnectAttempt: number;
  /** The voice connection was up at least once in this session. Until then a failure is "could not connect",
   *  never "the connection dropped", and nothing on screen is a stale copy of what was loaded. */
  everConnected: boolean;
  miniHidden: boolean;
};
export type Notice = { id: number; text: string; tone: 'info' | 'warn' };
type State = {
  session: RoomSession | null;
  leaveDialog: boolean;
  /** Set while the user's own leave/minimize navigation runs, so the room route lets itself be removed. */
  leaving: boolean;
  switchTo: { roomId: string; title: string; cover: string; via?: string } | null;
  notice: Notice | null;
  /** Last session found after a restart (the app was closed while in a room). */
  recovery: { roomId: string; title: string } | null;
};

/** Reconnect waits (ms): 1, 2, 4, 8, 16 s, then the session shows "disconnected" with a retry. */
export const RECONNECT_DELAYS = [1_000, 2_000, 4_000, 8_000, 16_000];
export const CONNECT_MS = 300;
/** Given up while I am away from the app, where nobody can press "Yeniden dene": tried again this often. */
export const AWAY_RETRY_MS = 30_000;
/**
 * No connection for this long while I am away: the phone lets go of the room's audio (engine.rest). An open room keeps
 * the phone awake, and a room that stays silent must not do so for hours.
 */
export const AWAY_REST_MS = 10 * 60_000;

let state: State = { session: null, leaveDialog: false, leaving: false, switchTo: null, notice: null, recovery: null };
const listeners = new Set<() => void>();
let engine: AudioEngine = createSimulatedEngine(() => isOnline());
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let connectTimer: ReturnType<typeof setTimeout> | undefined;
/** Runs while the room is silent and I am away (syncRest). */
let restTimer: ReturnType<typeof setTimeout> | undefined;
/** The engine let go of the phone's audio for this silence; it joins again when I am back in the app. */
let resting = false;
/** Stops both pending timers and forgets their handles. */
function stopRetry() {
  clearTimeout(retryTimer);
  retryTimer = undefined;
}
function stopTimers() {
  stopRetry();
  clearTimeout(connectTimer);
  connectTimer = undefined;
}
let noticeSeq = 0;
let persist: (s: { roomId: string; title: string } | null) => void = () => {};
let pendingLeave: (() => void) | null = null;
/** An outside call goes on now (phoneCall): kept apart from the session, so a room opened during it knows too. */
let outsideCall = false;
/** What I listen to beside the room now (audioFocus): kept apart from the session too. */
const besides = new Set<string>();
/** Between two rooms the engine keeps the last room's silence, so nothing is heard on the way out. */
let lastSoundOff = false;

const emit = (patch: Partial<State>) => {
  state = { ...state, ...patch };
  syncEngine();
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const getSession = () => state;
/** Tells on every change of the session, for what lives outside React (lib/live/room-activity). */
export const watchSession = subscribe;
export function useRoomSession() {
  return useSyncExternalStore(subscribe, getSession, getSession);
}
function patchSession(p: Partial<RoomSession>) {
  if (state.session) emit({ session: { ...state.session, ...p, ...(p.status === 'connected' ? { everConnected: true } : null) } });
}
const notify = (text: string, tone: Notice['tone'] = 'info') => emit({ notice: { id: ++noticeSeq, text, tone } });
export function clearNotice(id: number) {
  if (state.notice?.id === id) emit({ notice: null });
}

// --- Microphone: wanted vs really sent ---------------------------------------------------------------
export function micBlock(s: RoomSession | null): MicBlock {
  if (!s || s.status === 'ended') return 'connection';
  if (!s.seated) return 'not_seated';
  if (s.sanctionMuted) return s.micForMembers ? 'members_only' : 'sanctioned';
  if (s.modMuted) return 'mod_muted';
  if (s.inAppCall) return 'in_app_call';
  if (s.permission === 'denied') return 'permission';
  if (s.interruption) return s.interruption;
  if (s.audioSuspended || s.micAway) return 'background';
  if (s.status !== 'connected') return 'connection';
  return null;
}
export const micSending = (s: RoomSession | null) => !!s && s.micWant && micBlock(s) === null;
/** I listen to a voice message or the like (audioFocus): the room is silent on this phone and my mic is off meanwhile. */
export const listeningElsewhere = (s: RoomSession | null) => s?.interruption === 'focus_loss';
/** An outside call goes on (phoneCall): the room is silent on this phone and my mic is off, until it is over. */
export const inOutsideCall = (s: RoomSession | null) => s?.interruption === 'phone_call';
/** The room plays on this phone right now. */
export const hearing = (s: RoomSession | null) => !!s && s.status === 'connected' && !s.audioSuspended && !listeningElsewhere(s) && !inOutsideCall(s) && !s.soundOff;
export const MIC_BLOCK_LABEL: Record<Exclude<MicBlock, null>, string> = {
  not_seated: 'Mikrofonda değilsin',
  sanctioned: 'Sesli susturma uygulandı',
  members_only: 'Mikrofon bu odada üyelere açık',
  mod_muted: 'Oda yönetimi mikrofonunu kapattı',
  in_app_call: 'Mikrofon bire bir görüşmende',
  permission: 'Mikrofon izni yok',
  phone_call: 'Telefon görüşmesi sürüyor',
  call_ended: 'Arama bitti; odaya dönünce mikrofonun açılır',
  focus_loss: 'Başka bir ses dinliyorsun',
  background: 'Uygulama arka planda',
  connection: 'Oda bağlantısı yok',
};
/** The in-room connection line (SessionBanner); null while the connection is fine. `retry`: offer "Yeniden dene". */
export type ConnectionLine = { text: string; bad: boolean; retry: boolean };
export function connectionLine(s: RoomSession, offline: boolean): ConnectionLine | null {
  if (s.status === 'ended') return null;
  const attempt = s.reconnectAttempt ? ` (${s.reconnectAttempt}. deneme)` : '';
  if (!s.everConnected) {
    // Never joined: nothing dropped, and nothing on screen came from this room's connection yet.
    if (s.status === 'disconnected') return { text: 'Odaya bağlanılamadı. Ağ dönünce yeniden denenecek.', bad: true, retry: true };
    if (s.status === 'reconnecting') return { text: `Bağlanılamadı · yeniden deneniyor${attempt}.`, bad: false, retry: true };
    // Joining says nothing (owners, 29 Nov 2026: "bağlanıyor yazısı kalkacak"): the room is on screen at once and its
    // sound comes in when it is there. Only a real problem shows.
    if (s.status === 'connecting') return offline ? { text: 'İnternet bağlantısı yok.', bad: false, retry: false } : null;
    return null;
  }
  if (s.status === 'disconnected') return { text: 'Oda bağlantısı kesildi.', bad: true, retry: true };
  if (s.status === 'reconnecting' || offline) return { text: `Bağlantı koptu · yeniden bağlanılıyor${attempt}.`, bad: false, retry: s.status === 'reconnecting' };
  return null;
}
/** The engine always follows the session: one place decides whether the mic track is published and how loud the room plays. */
function syncEngine() {
  const s = state.session;
  // Before the mic: in a call the phone stops recording for the room, and after it records again before the mic opens.
  engine.setOutsideCall?.(s?.interruption === 'phone_call');
  engine.setPublishing(!!s && s.status !== 'ended' && micSending(s), !!s?.micWant && micBlock(s) === 'background');
  if (s) engine.setRoute(s.route);
  syncVolume();
  syncRest();
}
/** No connection and I am away from the app; an outside call may be what cut it, and is waited out (scheduleRetry). */
const silentAway = (s: RoomSession | null) => !!s && s.appState === 'background' && s.interruption !== 'phone_call' && s.status !== 'connected' && s.status !== 'ended';
function syncRest() {
  if (!silentAway(state.session)) {
    clearTimeout(restTimer);
    restTimer = undefined;
    resting = false;
    return;
  }
  if (restTimer !== undefined || resting) return;
  restTimer = setTimeout(() => {
    restTimer = undefined;
    resting = true;
    stopTimers();
    if (state.session?.status !== 'disconnected') patchSession({ status: 'disconnected' });
    engine.rest?.();
  }, AWAY_REST_MS);
}

// --- Open, switch, end -------------------------------------------------------------------------------
export type OpenResult = 'started' | 'same' | 'confirm';
/**
 * Opens a room, or brings back the one already open (no reconnect, no new join). Opening another room while
 * one is live asks first (the old one would be left).
 */
export function openRoom(roomId: string, info: { title: string; cover: string; via?: string; recovered?: boolean }): OpenResult {
  const cur = state.session;
  if (cur && cur.status !== 'ended' && cur.roomId === roomId) {
    if (cur.miniHidden) patchSession({ miniHidden: false });
    return 'same';
  }
  if (cur && cur.status !== 'ended') {
    emit({ switchTo: { roomId, title: info.title, cover: info.cover, via: info.via } });
    return 'confirm';
  }
  start(roomId, info);
  return 'started';
}
function start(roomId: string, info: { title: string; cover: string; via?: string; recovered?: boolean }) {
  stopTimers();
  const session: RoomSession = {
    roomId,
    via: info.via,
    title: info.title,
    cover: info.cover,
    startedAt: Date.now(),
    status: 'connecting',
    recovered: !!info.recovered,
    joined: false,
    micWant: false,
    seated: false,
    modMuted: false,
    sanctionMuted: false,
    micForMembers: false,
    sanctionChat: false,
    inAppCall: false,
    permission: 'granted',
    interruption: outsideCall ? 'phone_call' : besides.size ? 'focus_loss' : null,
    route: engine.stats().route,
    appState: 'active',
    audioSuspended: false,
    micAway: false,
    // Every entry starts with the room's sound on (owners, 19 Dec 2026). Turned off, it stays off for this whole visit:
    // the background, the mini card, the locked screen and a lost connection are the same visit.
    soundOff: false,
    reconnectAttempt: 0,
    everConnected: false,
    miniHidden: false,
  };
  // Came following someone from their profile: this visit's first voice token names them (lib/follow-room).
  wantVia(roomId, info.via);
  lastSoundOff = false;
  engine.connect(roomId);
  emit({ session, switchTo: null, recovery: null });
  persist({ roomId, title: info.title });
  if (info.recovered) notify('Odaya döndün; mikrofonun kapalı.');
  connectTimer = setTimeout(() => {
    connectTimer = undefined;
    if (state.session?.roomId !== roomId || state.session.status !== 'connecting') return;
    // A real engine says when it joined (engineEvent); only a missing network is decided here.
    if (engine.capabilities.reportsState) return void (isOnline() || lostConnection());
    if (isOnline()) patchSession({ status: 'connected' });
    else lostConnection();
  }, CONNECT_MS);
}
export function confirmSwitch() {
  const to = state.switchTo;
  if (!to) return;
  endRoom('switched');
  start(to.roomId, to);
}
export const cancelSwitch = () => emit({ switchTo: null });

/**
 * Ends the session in a safe order: stop sending the mic, close the voice connection, then drop the
 * session (the room screen unmounts and leaves the presence membership). Ending for a reason the user
 * didn't choose (kicked, server) keeps an "ended" session so the mini card can say what happened.
 */
export function endRoom(reason: EndReason, endText?: string, endBody?: string) {
  const s = state.session;
  if (!s || s.status === 'ended') return;
  stopTimers();
  state = { ...state, session: { ...s, micWant: false } };
  engine.setPublishing(false);
  // Left by choice ("Odadan çık", another room): the other phones hear it first (lib/live/room-bus 'bye').
  engine.disconnect(reason === 'left' || reason === 'switched');
  persist(null);
  // Ended by the room (kicked, closed by the server): keep an "ended" session so the UI can say why.
  const shown = reason === 'kicked' || reason === 'server';
  emit({ session: shown ? { ...s, micWant: false, status: 'ended', endReason: reason, endText, endBody } : null, leaveDialog: false });
}
/**
 * What an ended session says. The title is the server's own words when it gave any ("Oda şifresi yanlış",
 * "Bu odaya giremezsin", "Oda kapandı"); "Odadan çıkarıldın" only for a removal that came without words.
 * Someone who never got in is not told that their mic and voice connection were closed.
 */
export function endedText(s: Pick<RoomSession, 'endReason' | 'endText' | 'endBody' | 'everConnected' | 'title'>): { title: string; body: string } {
  const own = s.endText?.trim().replace(/\.$/, '');
  const closed = 'Mikrofonun ve ses bağlantın kapatıldı.';
  if (own) return { title: own, body: s.endBody?.trim() || (s.everConnected ? closed : `“${s.title}” odasına girilemedi.`) };
  if (s.endReason === 'server') return { title: 'Oda sona erdi', body: `“${s.title}” odası sunucu tarafından kapatıldı. ${closed}` };
  return { title: 'Odadan çıkarıldın', body: `Oda yönetimi seni “${s.title}” odasından çıkardı. ${closed}` };
}
/** Clears an ended session after the user read why it ended. */
export function dismissEnded() {
  if (state.session?.status === 'ended') emit({ session: null });
}

// --- Reported by the room screen -------------------------------------------------------------------------
export function reportRoomState(roomId: string, p: Partial<Pick<RoomSession, 'seated' | 'modMuted' | 'inAppCall' | 'joined' | 'micForMembers'>>) {
  const s = state.session;
  if (!s || s.roomId !== roomId || s.status === 'ended') return;
  if ((Object.keys(p) as (keyof typeof p)[]).every((k) => s[k] === p[k])) return;
  // Taken off the mic during an outside call: the call's end must not open it, nor a later mic (owners, 27 Dec 2026).
  const takenOff = p.seated === false && s.seated && onOutsideCall(s);
  patchSession(takenOff ? { ...p, micWant: false } : p);
}
export function setMicWant(on: boolean) {
  const s = state.session;
  if (!s || s.status === 'ended' || s.micWant === on) return;
  patchSession({ micWant: on });
}
/** "Oda sesi" on or off (the speaker button, Efektler ve ses); for this visit only. */
export function setRoomSound(on: boolean) {
  const s = state.session;
  if (!s || s.status === 'ended' || s.soundOff === !on) return;
  lastSoundOff = !on;
  patchSession({ soundOff: !on });
}

// --- Leave dialog, mini card ---------------------------------------------------------------------------
/** Back / close on the full room: ask "küçült" or "çık". `onContinue` replays a blocked back navigation. */
export function requestLeave(onContinue?: () => void) {
  pendingLeave = onContinue ?? null;
  if (!state.leaveDialog) emit({ leaveDialog: true });
}
export function closeLeaveDialog() {
  pendingLeave = null;
  emit({ leaveDialog: false });
}
/** Runs the blocked back navigation (if any) once; returns false when the caller must navigate itself. */
export function continueLeave(): boolean {
  const go = pendingLeave;
  pendingLeave = null;
  emit({ leaveDialog: false, leaving: true });
  go?.();
  return !!go;
}
/**
 * A room picked under "Şu an popüler" in the leave sheet: this room ends as a switch does (mic off first, voice
 * closed, membership left), the sheet closes and the blocked back navigation runs once. The caller then opens the
 * picked room's route, which starts its session without asking again (there is none left to switch from).
 */
export function leaveForRoom(): boolean {
  endRoom('switched');
  return continueLeave();
}
export function setLeaving(leaving: boolean) {
  if (state.leaving !== leaving) emit({ leaving });
}
export const setMiniHidden = (miniHidden: boolean) => patchSession({ miniHidden });

/** Room routes currently in the navigation stack, by room id (so "expand" can go back to one instead of stacking another). */
const openers = new Map<string, number>();
export function registerOpener(roomId: string) {
  openers.set(roomId, (openers.get(roomId) ?? 0) + 1);
  return () => {
    const n = (openers.get(roomId) ?? 1) - 1;
    if (n > 0) openers.set(roomId, n);
    else openers.delete(roomId);
  };
}
export const hasOpener = (roomId: string) => openers.has(roomId);

// --- App lifecycle ---------------------------------------------------------------------------------------
/**
 * Background never ends the session or touches the mic setting (micWant). On iPhone the mic is quiet meanwhile (micAway). With an engine that can't play audio in the
 * background, audio pauses until the app is back (shown as such, never as "connected and talking").
 */
export function onAppState(next: 'active' | 'background') {
  const s = state.session;
  if (!s || s.status === 'ended' || s.appState === next) return;
  if (next === 'background') {
    patchSession({ appState: 'background', audioSuspended: !engine.capabilities.backgroundAudio, micAway: engine.capabilities.mutesAway === true });
    // The OS may end the process while in the background: keep the room on disk for a safe reconnect.
    persist({ roomId: s.roomId, title: s.title });
    retryAway();
    return;
  }
  const wasSuspended = s.audioSuspended;
  const callEnded = s.interruption === 'call_ended';
  patchSession({ appState: 'active', audioSuspended: false, micAway: false, ...(callEnded ? { interruption: besides.size ? ('focus_loss' as const) : null } : null) });
  if (callEnded) tellCallEnded();
  // Back from the background the phone may play the voices at full again (Android restarts its audio): the
  // chosen volume is given once more, 0 while "Oda sesi" is off.
  resyncVolume();
  // Once more a moment later: the phone may restart its audio only after the app is back on screen.
  setTimeout(resyncVolume, 1500);
  if (wasSuspended) notify('Uygulama arka plandayken oda sesi durdu.', 'warn');
  if (!isOnline()) lostConnection();
  // Dropped for good while away: back in the app it tries again without waiting for a tap.
  else if (s.status === 'disconnected') retryNow();
}

// --- Network and reconnection ----------------------------------------------------------------------------
function lostConnection() {
  const s = state.session;
  if (!s || s.status === 'ended' || s.status === 'reconnecting' || s.status === 'disconnected') return;
  patchSession({ status: 'reconnecting', reconnectAttempt: 0 });
  scheduleRetry();
}
function scheduleRetry() {
  stopRetry();
  const s = state.session;
  if (!s || s.status !== 'reconnecting') return;
  // In an outside call it never gives up: many networks cut the internet for as long as the call lasts.
  const delay = RECONNECT_DELAYS[s.reconnectAttempt] ?? (onOutsideCall(s) ? RECONNECT_DELAYS[RECONNECT_DELAYS.length - 1] : undefined);
  if (delay === undefined) {
    patchSession({ status: 'disconnected' });
    notify('Oda bağlantısı kurulamadı.', 'warn');
    retryAway();
    return;
  }
  retryTimer = setTimeout(() => {
    retryTimer = undefined;
    tryReconnect();
  }, delay);
}
function tryReconnect() {
  const s = state.session;
  if (!s || (s.status !== 'reconnecting' && s.status !== 'disconnected')) return;
  // A real engine reports the join itself (engineEvent 'connected'); until then the session stays "reconnecting".
  if (engine.reconnect() && !engine.capabilities.reportsState) {
    patchSession({ status: 'connected', reconnectAttempt: 0 });
    // The first join that only worked on a retry is not a "re"-connection.
    if (s.everConnected) notify('Oda bağlantısı yeniden kuruldu.');
    return;
  }
  patchSession({ status: 'reconnecting', reconnectAttempt: s.reconnectAttempt + 1 });
  scheduleRetry();
}
/** Given up and away from the app: the same room is tried slowly until it is back or the phone lets go of it (syncRest). */
function retryAway() {
  const s = state.session;
  if (!s || s.status !== 'disconnected' || s.appState !== 'background' || resting) return;
  stopRetry();
  retryTimer = setTimeout(() => {
    retryTimer = undefined;
    if (engine.reconnect() && !engine.capabilities.reportsState) {
      patchSession({ status: 'connected', reconnectAttempt: 0 });
      if (s.everConnected) notify('Oda bağlantısı yeniden kuruldu.');
    } else retryAway();
  }, AWAY_RETRY_MS);
}
/** Called when the device's realtime connection goes down or comes back. */
export function onNetwork(up: boolean) {
  const s = state.session;
  if (!s || s.status === 'ended') return;
  if (!up) return lostConnection();
  if (s.status === 'reconnecting' || s.status === 'disconnected') {
    stopRetry();
    tryReconnect();
  }
}
export function retryNow() {
  const s = state.session;
  if (!s || (s.status !== 'disconnected' && s.status !== 'reconnecting')) return;
  patchSession({ status: 'reconnecting', reconnectAttempt: 0 });
  stopRetry();
  tryReconnect();
}

// --- Reported by a real voice engine (capabilities.reportsState) ----------------------------------------------
export type EngineEvent =
  | { type: 'connected' }
  /** The voice connection dropped; LiveKit retries by itself and the session's backoff calls reconnect(). */
  | { type: 'lost' }
  /** Joining failed. `final`: the server refused for good (room closed, banned, wrong password): no retry. */
  | { type: 'failed'; message: string; final: boolean; reason?: 'kicked' | 'server' }
  | { type: 'mic_denied' }
  /** What the server lets us do in this room (voice token / a live change): mic, and chat over data. */
  | { type: 'grant'; canPublish: boolean; canChat: boolean }
  /** The room removed us (kick) or was deleted on the voice server; `title` and `body`: the server's reason, if it said. */
  | { type: 'removed'; reason: 'kicked' | 'server'; title?: string; body?: string };
export function engineEvent(roomId: string, e: EngineEvent) {
  const s = state.session;
  if (!s || s.roomId !== roomId || s.status === 'ended') return;
  switch (e.type) {
    case 'connected': {
      stopRetry();
      if (s.status === 'connected') return;
      patchSession({ status: 'connected', reconnectAttempt: 0 });
      resyncVolume();
      // Once more a moment later: the phone may restart its audio only after the connection is back.
      setTimeout(resyncVolume, 1500);
      if (s.everConnected && (s.status === 'reconnecting' || s.status === 'disconnected')) notify('Oda bağlantısı yeniden kuruldu.');
      return;
    }
    case 'lost':
      return lostConnection();
    case 'failed':
      if (e.final) return endRoom(e.reason ?? 'server', e.message);
      // Not reachable right now (network, server busy): the backoff tries again, then offers "yeniden dene".
      return lostConnection();
    case 'mic_denied':
      return setPermission(false);
    case 'grant': {
      const mic = !e.canPublish;
      const chat = !e.canChat;
      if (s.sanctionMuted === mic && s.sanctionChat === chat) return;
      patchSession({ sanctionMuted: mic, sanctionChat: chat });
      // In a room whose mics are for its members this is the room's rule (and staff letting me up), not a mute.
      if (mic && !s.sanctionMuted && !s.micForMembers) notify('Sesli susturma uygulandı; mikrofon açılamaz.', 'warn');
      else if (!mic && s.sanctionMuted && !s.micForMembers) notify('Sesli susturman bitti.');
      if (chat && !s.sanctionChat) notify('Yazılı susturma uygulandı; sohbete yazamazsın.', 'warn');
      else if (!chat && s.sanctionChat) notify('Yazılı susturman bitti.');
      return;
    }
    case 'removed':
      return endRoom(e.reason, e.title, e.body);
  }
}

// --- Device events (from the OS in a real build; from the test panel in the prototype) ----------------
/** From an answered outside call until I am back in the app after it. */
const onOutsideCall = (s: RoomSession) => s.interruption === 'phone_call' || s.interruption === 'call_ended';
/**
 * An outside call (phone, WhatsApp…) was answered, or is over (lib/outside-call). Owners, 27 Dec 2026: answered, my mic in
 * the room turns off by itself; over and back in the room, it turns on by itself; nobody leaves the room or their mic for
 * it. What I asked for with the mic button (micWant) isn't touched: a mic I had turned off stays off.
 */
export function phoneCall(active: boolean) {
  outsideCall = active;
  const s = state.session;
  if (!s || s.status === 'ended') return;
  if (active) {
    if (s.interruption !== 'phone_call') patchSession({ interruption: 'phone_call' });
    return;
  }
  if (s.interruption !== 'phone_call') return;
  // The call may have left the voices at another volume: the room plays as it did before (owners, 27 Dec 2026), 0 while
  // "Oda sesi" is off. The phone's own volume and speaker: modules/similar-room-service RoomSound.
  played = -1;
  setTimeout(resyncVolume, 1500);
  if (s.appState === 'background') return patchSession({ interruption: 'call_ended' });
  patchSession({ interruption: besides.size ? 'focus_loss' : null });
  tellCallEnded();
}
function tellCallEnded() {
  if (micSending(state.session)) notify('Arama bitti; mikrofonun yeniden açık.');
}
/**
 * I listen to something beside the room for a moment (a voice message, here or in another app: lib/other-sound). The room
 * is silent on this phone and my mic off meanwhile; both resume as they were once nothing of it plays any more. A call
 * comes first: it silences the room by itself. `who`: whose sound it is, as two may overlap.
 */
export function audioFocus(gone: boolean, who = 'phone') {
  if (gone) besides.add(who);
  else besides.delete(who);
  const lost = besides.size > 0;
  const s = state.session;
  if (!s || s.status === 'ended') return;
  if (lost && !s.interruption) patchSession({ interruption: 'focus_loss' });
  if (!lost && s.interruption === 'focus_loss') {
    patchSession({ interruption: null });
    // The other sound may have left the phone's audio changed, as after the background.
    resyncVolume();
  }
}
export function setRoute(route: AudioRoute) {
  const s = state.session;
  if (!s || s.route === route) return;
  patchSession({ route });
  notify(route === 'bluetooth' ? 'Ses Bluetooth kulaklığa geçti.' : 'Bluetooth ayrıldı; ses telefon hoparlörüne geçti.');
}
export function setPermission(granted: boolean) {
  const s = state.session;
  if (!s || s.status === 'ended') return;
  const permission = granted ? 'granted' : 'denied';
  if (s.permission === permission) return;
  patchSession({ permission });
  if (!granted) notify('Mikrofon izni kaldırıldı; konuşmak için ayarlardan izin ver.', 'warn');
}

// --- Restart recovery ------------------------------------------------------------------------------------
export const setPersist = (fn: typeof persist) => (persist = fn);
export const setRecovery = (recovery: State['recovery']) => emit({ recovery });

// --- Engine and test support -------------------------------------------------------------------------------
export const engineInfo = () => ({ name: engine.name, capabilities: engine.capabilities, stats: engine.stats() });
export function setEngine(next: AudioEngine) {
  engine = next;
  engine.setNoiseSuppression?.(denoise);
  engine.setRawMic?.(rawMic);
  played = -1;
  syncVolume();
}
// "Gürültü Engelleme" (settings.micDenoise): kept here so a new engine starts with it.
let denoise = true;
export function setNoiseSuppression(on: boolean) {
  denoise = on;
  engine.setNoiseSuppression?.(on);
}
// "Ham mikrofon" (settings.micRaw): the mic without any voice processing, for singing; kept for a new engine too.
let rawMic = false;
export function setRawMic(on: boolean) {
  rawMic = on;
  engine.setRawMic?.(on);
}
// DJ modu (lib/live/dj-live): for the room I am in now; it ends with the room, so a new engine starts without it.
export function setDjMode(dj: DjMode | null) {
  engine.setDjMode?.(dj);
}
// "Konuşma sesi" (settings.voiceVolume): how loud the room's voices play on this phone.
let volume = 1;
export function setPlaybackVolume(v: number) {
  volume = Math.max(0, Math.min(1, Number.isFinite(v) ? v : 1));
  syncVolume();
}
/** The voices' volume the engine was last given (-1: none yet); given again only when it changes. */
let played = -1;
/** Silent during a 1v1 call, an outside call (owners, 27 Dec 2026) or a voice message, and while the room sound is off; otherwise "Konuşma sesi". */
function syncVolume() {
  const v = callHold || inOutsideCall(state.session) || listeningElsewhere(state.session) || (state.session ? state.session.soundOff : lastSoundOff) ? 0 : volume;
  if (v === played) return;
  played = v;
  engine.setPlaybackVolume?.(v);
}
/** Gives the engine the volume again even if unchanged: the phone's audio may have reset it. */
function resyncVolume() {
  played = -1;
  syncVolume();
}
/** My camera in the room (a Video layout's camera seat): the room screen decides when; only a real engine sends it. */
export const setRoomCamera = (on: boolean) => engine.setCamera?.(on);
/**
 * A 1v1 call (lib/call-media) holds the room instead of ending it: I stay in the room (its screen takes me off my
 * mic to the Balkon and says so) while its voices go quiet on this phone, and my mic in it is off. When the call
 * ends the room plays again as set; the mic stays off until I ask for it.
 */
let callHold = false;
export function holdForCall(on: boolean) {
  if (callHold === on) return;
  callHold = on;
  syncVolume();
  const s = state.session;
  if (on && s && s.status !== 'ended' && s.micWant) patchSession({ micWant: false });
}
export function resetSession() {
  outsideCall = false;
  besides.clear();
  callHold = false;
  lastSoundOff = false;
  volume = 1;
  played = -1;
  stopTimers();
  clearTimeout(restTimer);
  restTimer = undefined;
  resting = false;
  pendingLeave = null;
  openers.clear();
  persist = () => {};
  engine = createSimulatedEngine(() => isOnline());
  state = { session: null, leaveDialog: false, leaving: false, switchTo: null, notice: null, recovery: null };
}
