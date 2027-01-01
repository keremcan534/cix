// Room stage server stand-in ("Yayına Katılma Modu" + ortak izleme). Per room it owns the selected mode and
// mic layout and the one shared YouTube playback state. Every change is validated here — role, room level,
// layout availability, the capacity rule and the video link — so a layout id sent straight from a client is
// checked exactly like one picked in the sheet. Screens only render what this module holds.
//
// Seats stay in lib/room-presence: this module only asks it who sits where and resizes it after a valid change.
// No backend exists in the prototype; in the real product these functions run on the server.
import { useSyncExternalStore } from 'react';

import { userById } from '@/data/mock';
import { onRoomLevelValues, roomLevelValues } from '@/data/room-level-values';
import { ROOM_MODES, layoutsAt, type ModeId, type RoomFeature, type RoomLayout } from '@/data/room-layouts';
import { getRoom, isOnline, leaveSeat, resize, roleOf, setLocks, takeSeat, type Result, type RoomLive } from '@/lib/room-presence';
import { YT_ERRORS, parseYouTubeUrl } from '@/lib/youtube';
import { freeMic } from '@/lib/crown-seat';

export type PlaybackStatus = 'playing' | 'paused' | 'ended' | 'error';
/** The room's one shared player. `position` (seconds) is where the video was at `updatedAt` (ms). */
export type PlaybackState = {
  provider: 'youtube';
  videoId: string;
  playbackStatus: PlaybackStatus;
  position: number;
  updatedAt: number;
  updatedBy: string;
  /** Reported by a player once known (seconds). */
  duration?: number;
  error?: string;
};
export type RoomStage = {
  roomId: string;
  /** null = the room's classic mic grid (its capacity from the room settings, as before this feature). */
  modeId: ModeId | null;
  layoutId: string | null;
  playback: PlaybackState | null;
  version: number;
};
/** What the server knows about the room (level from room XP, settings); synced from the room settings. */
export type StageInfo = {
  level: number;
  /** Room theme (data/catalog ROOM_THEMES); PK badges show only in a PK room. */
  theme: string;
  /** "Oda işlevlerini yönet": owner only, or owner and admins. */
  manageFunctions: 'owner' | 'admins';
  classicCapacity: number;
  classicMax: number;
  features: RoomFeature[];
};
export type StageAudit = { id: string; at: number; roomId: string; actor: string; action: string; target: string; ok: boolean; note?: string };
type State = { stages: Record<string, RoomStage>; info: Record<string, StageInfo>; layouts: RoomLayout[]; audit: StageAudit[] };

export const ALL_FEATURES: RoomFeature[] = ['youtube', 'camera'];
/** Players closer than this (seconds) to the room position are left alone; further away they seek. */
export const SYNC_TOLERANCE_S = 2;
export const SEEK_STEP_S = 10;

let state: State = { stages: {}, info: {}, layouts: layoutsAt(roomLevelValues().layouts), audit: [] };
const listeners = new Set<() => void>();
const emit = (patch: Partial<State>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const getStages = () => state;
export const getStage = (roomId: string): RoomStage | undefined => state.stages[roomId];
export const getStageInfo = (roomId: string): StageInfo | undefined => state.info[roomId];
export function useStages() {
  return useSyncExternalStore(subscribe, getStages, getStages);
}

const rid = () => Math.random().toString(36).slice(2, 10);
const fail = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });
function put(s: RoomStage) {
  emit({ stages: { ...state.stages, [s.roomId]: { ...s, version: s.version + 1 } } });
}
function log(roomId: string, actor: string, action: string, target: string, ok: boolean, note?: string) {
  emit({ audit: [{ id: rid(), at: Date.now(), roomId, actor, action, target, ok, note }, ...state.audit].slice(0, 200) });
}
const OFFLINE = 'Bağlantı yok. Değişiklik gönderilmedi; bağlantı gelince yeniden dene.';

// --- Catalog ---------------------------------------------------------------------------------------------
export const layoutById = (id: string | null | undefined) => (id ? state.layouts.find((l) => l.id === id) : undefined);
export const modeById = (id: ModeId) => ROOM_MODES.find((m) => m.id === id)!;
export const enabledModes = () => ROOM_MODES.filter((m) => m.isEnabled).sort((a, b) => a.sortOrder - b.sortOrder);
/** A red/blue team layout: outside a PK room its zones aren't drawn, so it looks like the plain layout of its size. */
export const isTeamLayout = (l: RoomLayout) => l.layoutSchema.slots.some((s) => s.team);
/**
 * Cards of one tab: enabled layouts of the mode, in catalog order. With `pkRoom: false` the team layouts are left
 * out (they would show as copies of the plain ones), except `keep` (the room's current layout stays visible).
 */
export const layoutsOf = (modeId: ModeId, opts?: { pkRoom: boolean; keep?: string | null }) =>
  state.layouts
    .filter((l) => l.modeId === modeId && (l.isEnabled || l.id === opts?.keep) && (!opts || opts.pkRoom || !isTeamLayout(l) || l.id === opts.keep))
    .sort((a, b) => a.sortOrder - b.sortOrder);
/** Replaces the catalog: the levels the panel's Oda seviyeleri gave each layout (below), and the tests. */
export const setLayoutCatalog = (layouts: RoomLayout[]) => emit({ layouts });
onRoomLevelValues((v) => setLayoutCatalog(layoutsAt(v.layouts)));

export type Access = { ok: true } | { ok: false; code: 'disabled' | 'level' | 'feature' | 'soon'; reason: string };
const FEATURE_NAME: Record<RoomFeature, string> = { youtube: 'YouTube oynatıcı', camera: 'Görüntülü yuvalar' };
/** Can this room use the layout at all (independent of who asks)? Also drives the lock on the cards. */
export function layoutAccess(l: RoomLayout, info: Pick<StageInfo, 'level' | 'features'>): Access {
  if (!l.isEnabled || !modeById(l.modeId).isEnabled) return { ok: false, code: 'disabled', reason: 'Bu yerleşim şu an kullanıma kapalı.' };
  // Görüntülü mikrofonlar closed from the panel (remote config videoSeats): Yakında, whatever the room's level.
  if (l.requiresFeature === 'camera' && !info.features.includes('camera')) return { ok: false, code: 'soon', reason: 'Görüntülü mikrofonlar yakında açılacak.' };
  if (info.level < l.minimumRoomLevel) return { ok: false, code: 'level', reason: `Oda Lv.${l.minimumRoomLevel} gerekir; bu oda Lv.${info.level}. Oda XP'si hediyelerle artar.` };
  if (l.requiresFeature && !info.features.includes(l.requiresFeature)) return { ok: false, code: 'feature', reason: `${FEATURE_NAME[l.requiresFeature]} bu odada açık değil.` };
  return { ok: true };
}

// --- Room setup (silent, like room-presence seedRoom) ------------------------------------------------------
/** Creates the room's stage the first time the room is opened; later visits find it as it is. */
export function seedStage(roomId: string, opts: { layoutId?: string | null; info: StageInfo }): RoomStage {
  if (!state.info[roomId]) state = { ...state, info: { ...state.info, [roomId]: opts.info } };
  const have = state.stages[roomId];
  if (have) return have;
  const l = layoutById(opts.layoutId);
  const stage: RoomStage = { roomId, modeId: l?.modeId ?? null, layoutId: l?.id ?? null, playback: null, version: 0 };
  state = { ...state, stages: { ...state.stages, [roomId]: stage } };
  return stage;
}
/** Keeps the server's room facts in step with the room settings (level, theme, who manages functions). */
export function setStageInfo(roomId: string, info: StageInfo) {
  const cur = state.info[roomId];
  if (cur && JSON.stringify(cur) === JSON.stringify(info)) return;
  emit({ info: { ...state.info, [roomId]: info } });
}
export function stageCapacity(roomId: string) {
  const l = layoutById(state.stages[roomId]?.layoutId);
  return l ? l.microphoneCapacity : (state.info[roomId]?.classicCapacity ?? 0);
}
export const stageLayout = (roomId: string) => layoutById(state.stages[roomId]?.layoutId);

// --- Permission ------------------------------------------------------------------------------------------
/**
 * Who may change the mode/layout and control the shared player: the room owner, and admins when the room
 * lets admins manage room functions (the existing "Oda işlevlerini yönet" setting). Roles come from the
 * presence server, never from the client.
 */
export function stagePermission(roomId: string, actorId: string): string | null {
  const role = roleOf(roomId, actorId);
  if (role === 'owner') return null;
  if (role === 'admin') return (state.info[roomId]?.manageFunctions ?? 'admins') === 'admins' ? null : 'Bu odada düzeni ve ortak oynatıcıyı yalnızca oda sahibi yönetir.';
  return 'Düzeni ve ortak oynatıcıyı yalnızca oda sahibi veya yöneticiler değiştirebilir.';
}
export const canManageStage = (roomId: string, actorId: string) => stagePermission(roomId, actorId) === null;

// --- Capacity rule ---------------------------------------------------------------------------------------
/**
 * Where the people beyond a smaller capacity go (`seat` null: the Balkon), in the order to move them; the same rule as
 * the server's (server/api/seat-settle-rules.mjs fitPlan, owners, 22 Dec 2026). The layout always changes: the owner
 * beyond it goes to mic 1 when it is empty, else to the lowest free mic (whoever sits on mic 1 stays; that one makes way
 * only when no mic is free); everyone else goes to a free, unlocked mic in order (mic 1 last and only when `crown`:
 * lib/crown-seat, the owner doesn't keep it), or to the Balkon. Empty: nobody sits beyond it.
 */
export function planInside(seats: (string | null)[], locked: number[], capacity: number, hostId: string, crown = false): { uid: string; seat: number | null }[] {
  const beyond = seats.slice(capacity).filter((uid): uid is string => !!uid);
  const ownerOut = beyond.includes(hostId);
  const free = Array.from({ length: capacity }, (_, i) => i).filter((i) => i > 0 && !seats[i] && !locked.includes(i));
  if (!ownerOut && crown && !seats[0] && !locked.includes(0)) free.push(0);
  const ownerTo = ownerOut && seats[0] ? (free.shift() ?? 0) : 0;
  const give = (uid: string) => ({ uid, seat: free.shift() ?? null });
  return [
    ...(ownerOut && seats[0] && ownerTo === 0 ? [give(seats[0])] : []),
    ...(ownerOut ? [{ uid: hostId, seat: ownerTo }] : []),
    ...beyond.filter((uid) => uid !== hostId).map(give),
  ];
}
/** Moves them on this phone (a demo room; in a server room the server does: rooms.mjs fitSeats). */
function fitInside(roomId: string, capacity: number, crown: boolean) {
  const r = getRoom(roomId);
  if (!r) return;
  const plan = planInside(r.seats, r.locked, capacity, r.ownerId, crown);
  if (plan.some((p) => p.seat !== null && r.locked.includes(p.seat))) setLocks(roomId, r.locked.filter((i) => i !== 0));
  for (const p of plan) {
    if (p.seat === null) leaveSeat(roomId, p.uid);
    else takeSeat(roomId, p.uid, p.seat);
  }
}

// --- Changing the layout ------------------------------------------------------------------------------------
/** Why `actorId` may not pick this layout now (offline, unknown, no right, the room's level), or null. */
export function layoutRefusal(roomId: string, actorId: string, layoutId: string | null): string | null {
  const info = state.info[roomId];
  if (!state.stages[roomId] || !info) return 'Oda bulunamadı.';
  if (!isOnline()) return OFFLINE;
  const target = layoutId === null ? null : layoutById(layoutId);
  if (layoutId !== null && !target) {
    log(roomId, actorId, 'Reddedildi: düzen değiştirme', String(layoutId), false, 'Bilinmeyen yerleşim');
    return 'Bu yerleşim bulunamadı.';
  }
  const access = target ? layoutAccess(target, info) : null;
  const why = stagePermission(roomId, actorId) ?? (access && !access.ok ? access.reason : null);
  if (why) log(roomId, actorId, 'Reddedildi: düzen değiştirme', target ? `${modeById(target.modeId).name} · ${target.name}` : 'Klasik düzen', false, why);
  return why;
}
/**
 * Changes the room's layout (null = back to the classic grid). Checks, in order: connection, layout exists
 * and is open, permission, room level / feature. On success whoever sits beyond the new limit is moved
 * (planInside; `crown`: mic 1 is open to others too), the seats are resized, seat locks outside the new
 * capacity are dropped, and leaving a layout with a screen pauses the shared video at its current position.
 */
export function changeLayout(roomId: string, actorId: string, layoutId: string | null, now = Date.now(), crown = false): Result<{ stage: RoomStage }> {
  const no = layoutRefusal(roomId, actorId, layoutId);
  if (no) return fail(no);
  const s = state.stages[roomId];
  const info = state.info[roomId];
  const target = layoutId === null ? null : layoutById(layoutId)!;
  const name = target ? `${modeById(target.modeId).name} · ${target.name}` : 'Klasik düzen';
  if (s.layoutId === (target?.id ?? null)) return { ok: true, stage: s };
  const capacity = target ? target.microphoneCapacity : info.classicCapacity;
  fitInside(roomId, capacity, crown);
  const r = getRoom(roomId);
  if (r) {
    resize(roomId, capacity);
    if (r.locked.some((i) => i >= capacity)) setLocks(roomId, r.locked.filter((i) => i < capacity));
  }
  let playback = s.playback;
  if (playback && !target?.layoutSchema.content && playback.playbackStatus === 'playing') {
    playback = { ...playback, playbackStatus: 'paused', position: expectedPosition(playback, now), updatedAt: now, updatedBy: actorId };
  }
  put({ ...s, modeId: target?.modeId ?? null, layoutId: target?.id ?? null, playback });
  log(roomId, actorId, 'Düzeni değiştirdi', name, true);
  return { ok: true, stage: state.stages[roomId] };
}
/** Why `actorId` may not give the classic grid `capacity` mics now, or null. */
export function classicRefusal(roomId: string, actorId: string, capacity: number): string | null {
  const info = state.info[roomId];
  if (!state.stages[roomId] || !info) return 'Oda bulunamadı.';
  if (!isOnline()) return OFFLINE;
  const why = stagePermission(roomId, actorId);
  if (why) return why;
  return capacity < 1 || capacity > info.classicMax ? `Klasik düzende bu odada en fazla ${info.classicMax} mikrofon açılabilir.` : null;
}
/** Classic grid mic count (owner settings): whoever sits beyond it is moved the same way; applied to the seats only while classic is on. */
export function setClassicCapacity(roomId: string, actorId: string, capacity: number, crown = false): Result {
  const no = classicRefusal(roomId, actorId, capacity);
  if (no) return fail(no);
  const info = state.info[roomId];
  if (state.stages[roomId].layoutId === null) {
    fitInside(roomId, capacity, crown);
    resize(roomId, capacity);
    const r = getRoom(roomId);
    if (r?.locked.some((i) => i >= capacity)) setLocks(roomId, r.locked.filter((i) => i < capacity));
  }
  emit({ info: { ...state.info, [roomId]: { ...info, classicCapacity: capacity } } });
  return { ok: true };
}

/**
 * A server room's layout and classic mic count as the server keeps them (chosen by the owner or a room admin on
 * their phone; the server checked who may). Applied on every other phone without the permission and capacity
 * checks: the mics grow or shrink to match, and an unknown layout id falls back to the classic grid.
 */
export function applyServerStage(roomId: string, opts: { layoutId: string | null; classicCapacity: number }, now = Date.now()) {
  const s = state.stages[roomId];
  const info = state.info[roomId];
  if (!s || !info) return;
  const target = layoutById(opts.layoutId) ?? null;
  const capacity = target ? target.microphoneCapacity : opts.classicCapacity;
  const r = getRoom(roomId);
  if (r) {
    resize(roomId, capacity);
    if (r.locked.some((i) => i >= capacity)) setLocks(roomId, r.locked.filter((i) => i < capacity));
  }
  if (info.classicCapacity !== opts.classicCapacity) emit({ info: { ...state.info, [roomId]: { ...info, classicCapacity: opts.classicCapacity } } });
  if (s.layoutId === (target?.id ?? null)) return;
  let playback = s.playback;
  if (playback && !target?.layoutSchema.content && playback.playbackStatus === 'playing') {
    playback = { ...playback, playbackStatus: 'paused', position: expectedPosition(playback, now), updatedAt: now };
  }
  put({ ...s, modeId: target?.modeId ?? null, layoutId: target?.id ?? null, playback });
}

// --- Slot states --------------------------------------------------------------------------------------------
export type SlotState = 'empty' | 'locked' | 'invited' | 'on' | 'mic_off' | 'mod_muted';
export const SLOT_STATE_LABEL: Record<SlotState, string> = {
  empty: 'boş',
  locked: 'kilitli',
  invited: 'davet bekliyor',
  on: 'mikrofonu açık',
  mic_off: 'mikrofonu kapalı',
  mod_muted: 'yönetim tarafından susturuldu',
};
/**
 * State of every numbered mic, from the presence model. A pending invite marks the seat it asked for, or the
 * free seat it will take when accepted. `micOff(uid)` says whether someone's own mic switch is off.
 */
export function slotStates(r: RoomLive, micOff: (uid: string) => boolean): { state: SlotState; invitee?: string }[] {
  const out: { state: SlotState; invitee?: string }[] = r.seats.map((uid, i) =>
    uid ? { state: r.micMuted.includes(uid) ? 'mod_muted' : micOff(uid) ? 'mic_off' : 'on' } : { state: r.locked.includes(i) ? 'locked' : 'empty' },
  );
  for (const inv of [...r.invites].reverse()) {
    if (inv.status !== 'pending') continue;
    const asked = inv.seat !== undefined && inv.seat >= 0 && out[inv.seat]?.state === 'empty' ? inv.seat : -1;
    // An invite to any mic: the one it will take (lib/crown-seat freeMic, mic 1 last).
    const seat = asked >= 0 ? asked : freeMic(out.map((x) => (x.state === 'empty' ? null : 'x')), [], true);
    if (seat >= 0) out[seat] = { state: 'invited', invitee: inv.toId };
  }
  return out;
}

// --- Shared playback ("ortak izleme") ---------------------------------------------------------------------------
/** Where the room's video is now: a playing video moved on by the time since the last change. */
export function expectedPosition(p: Pick<PlaybackState, 'playbackStatus' | 'position' | 'updatedAt' | 'duration'>, now = Date.now()) {
  const pos = p.playbackStatus === 'playing' ? p.position + Math.max(0, now - p.updatedAt) / 1000 : p.position;
  return p.duration ? Math.min(pos, p.duration) : pos;
}
/**
 * What one viewer's player must do to match the room (on reconnect, on every room change, and periodically):
 * seek when further than the tolerance, and play or pause like the room. A viewer who paused or muted for
 * themselves passes `localHold` and is left alone.
 */
export function playerSync(p: PlaybackState, local: { position: number; playing: boolean }, now = Date.now(), localHold = false) {
  const target = expectedPosition(p, now);
  const play = p.playbackStatus === 'playing' && !localHold;
  const seek = !localHold && Math.abs(local.position - target) > SYNC_TOLERANCE_S ? target : null;
  return { seek, play, target };
}

function controlled(roomId: string, actorId: string, action: string): { ok: false; reason: string } | { ok: true; s: RoomStage } {
  const s = state.stages[roomId];
  if (!s) return fail('Oda bulunamadı.');
  if (!isOnline()) return fail(OFFLINE);
  const why = stagePermission(roomId, actorId);
  if (why) {
    log(roomId, actorId, `Reddedildi: ${action}`, s.playback?.videoId ?? '-', false, why);
    return fail(why);
  }
  if (!layoutById(s.layoutId)?.layoutSchema.content) return fail('Bu düzende ortak ekran yok. Sinema Salonu düzeni seç.');
  return { ok: true, s };
}
/** Opens a YouTube link for the whole room (validated; only the video id is stored). Starts playing. */
export function setVideo(roomId: string, actorId: string, url: string, now = Date.now()): Result<{ playback: PlaybackState }> {
  const c = controlled(roomId, actorId, 'video açma');
  if (!c.ok) return c;
  const parsed = parseYouTubeUrl(url);
  if (!parsed.ok) {
    log(roomId, actorId, 'Reddedildi: video açma', url.slice(0, 80), false, parsed.reason);
    return parsed;
  }
  const playback: PlaybackState = { provider: 'youtube', videoId: parsed.videoId, playbackStatus: 'playing', position: parsed.startSeconds ?? 0, updatedAt: now, updatedBy: actorId };
  put({ ...c.s, playback });
  log(roomId, actorId, 'Video açtı', parsed.videoId, true);
  return { ok: true, playback };
}
function control(roomId: string, actorId: string, action: string, next: (p: PlaybackState) => PlaybackState | string): Result<{ playback: PlaybackState }> {
  const c = controlled(roomId, actorId, action);
  if (!c.ok) return c;
  const p = c.s.playback;
  if (!p) return fail('Odada açık bir video yok.');
  const n = next(p);
  if (typeof n === 'string') return fail(n);
  put({ ...c.s, playback: n });
  log(roomId, actorId, action, p.videoId, true);
  return { ok: true, playback: n };
}
export const playVideo = (roomId: string, actorId: string, now = Date.now()) =>
  control(roomId, actorId, 'Oynattı', (p) => {
    if (p.playbackStatus === 'error') return p.error ?? 'Bu video oynatılamıyor.';
    const at = p.playbackStatus === 'ended' ? 0 : expectedPosition(p, now);
    return { ...p, playbackStatus: 'playing', position: at, updatedAt: now, updatedBy: actorId };
  });
export const pauseVideo = (roomId: string, actorId: string, now = Date.now()) =>
  control(roomId, actorId, 'Duraklattı', (p) => (p.playbackStatus === 'error' ? p : { ...p, playbackStatus: 'paused', position: expectedPosition(p, now), updatedAt: now, updatedBy: actorId }));
/** Seek to an absolute position (seconds); clamped to the video. Keeps playing or paused as it was. */
export const seekVideo = (roomId: string, actorId: string, seconds: number, now = Date.now()) =>
  control(roomId, actorId, 'Konum değiştirdi', (p) => {
    if (!Number.isFinite(seconds)) return 'Geçersiz konum.';
    if (p.playbackStatus === 'error') return p.error ?? 'Bu video oynatılamıyor.';
    const position = Math.max(0, p.duration ? Math.min(seconds, p.duration) : seconds);
    return { ...p, position, playbackStatus: p.playbackStatus === 'ended' ? 'paused' : p.playbackStatus, updatedAt: now, updatedBy: actorId };
  });
export function stopVideo(roomId: string, actorId: string): Result {
  const c = controlled(roomId, actorId, 'Videoyu kapattı');
  if (!c.ok) return c;
  if (!c.s.playback) return { ok: true };
  put({ ...c.s, playback: null });
  log(roomId, actorId, 'Videoyu kapattı', c.s.playback.videoId, true);
  return { ok: true };
}
/**
 * A viewer's player reports what only YouTube knows: the duration, the end, or an error. Errors that belong to
 * the video (removed, private, not embeddable) mark it for the whole room; device errors stay on that device.
 * A report about another video than the current one is ignored (it arrived late).
 */
export function reportPlayer(roomId: string, reporterId: string, report: { videoId: string; duration?: number; ended?: boolean; errorCode?: number }, now = Date.now()) {
  const s = state.stages[roomId];
  const p = s?.playback;
  if (!s || !p || p.videoId !== report.videoId || !getRoom(roomId)?.members.includes(reporterId)) return;
  let next = p;
  if (report.duration && report.duration > 0 && p.duration !== report.duration) next = { ...next, duration: report.duration };
  if (report.errorCode !== undefined && YT_ERRORS[report.errorCode]?.videoLevel && p.playbackStatus !== 'error') {
    next = { ...next, playbackStatus: 'error', error: YT_ERRORS[report.errorCode].text, position: expectedPosition(p, now), updatedAt: now };
  }
  if (report.ended && p.playbackStatus === 'playing' && next.duration && expectedPosition(next, now) >= next.duration - SYNC_TOLERANCE_S) {
    next = { ...next, playbackStatus: 'ended', position: next.duration, updatedAt: now };
  }
  if (next !== p) put({ ...s, playback: next });
}

/**
 * Server rooms: the video the server keeps (server/api/room-video.mjs, through the room metadata), already on this
 * phone's clock (lib/live/room-video videoPlayback). `key` names that server state: the same state again changes
 * nothing, so what this phone learned about the video since (its length, its end, a YouTube error) stays until the
 * server says something new. A video that stays the same keeps its known length.
 */
const serverVideo = new Map<string, string>();
export function applyServerVideo(roomId: string, playback: PlaybackState | null, key: string) {
  const s = state.stages[roomId];
  if (!s || serverVideo.get(roomId) === key) return;
  serverVideo.set(roomId, key);
  const cur = s.playback;
  const next = playback && cur?.videoId === playback.videoId && cur.duration ? { ...playback, duration: cur.duration } : playback;
  put({ ...s, playback: next });
}

/** Test support: forget all stages and restore the catalog. */
export function resetStages() {
  serverVideo.clear();
  state = { stages: {}, info: {}, layouts: layoutsAt(roomLevelValues().layouts), audit: [] };
}
