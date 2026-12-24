// Oda içi PK in a server room (server/api/pk.mjs): the server keeps the PK, its clock and its points, so every
// phone in the room shows the same PK, score and result. This file reads it into the PK store (lib/pk), which
// the boards, the result and the crowns already draw, and starts or cancels one for the room's owner or admins.
// Odalar arası PK (server/api/pk-cross.mjs) comes with the same read: the room's staff invite another room, the
// invited room's staff answer (useIncomingCrossPk: their answer card), and either side ends it early.
//
// The PK is read on entering the room, when the server announces a change ({ type: 'pk' } on the room's voice
// connection; for a cross-room PK also a gift scored in the other room), after a gift is announced while a PK
// runs, when the invite, the countdown and the time run out, and every few seconds as a fallback (a packet can be
// missed around a reconnect). On a mic while the room's PK runs and not in it yet (I came after the start), this
// phone asks the server to let me join (useRoomPkJoin): the server checks my mic and picks my team.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import type { Room } from '@/data/mock';
import * as api from '@/lib/api';
import { message, once, rememberUser, roomOf, toLocal, toServer } from '@/lib/live';
import { onServerPk, onSignal } from '@/lib/live/room-bus';
import { PK_GIFT_SPREAD_MS, pkGiftDelay, pkMomentDelay, soonByKey } from '@/lib/live/pace';
import { applyServerCrossPk, applyServerPk, inRoomPk, markPkSeen, pkOfRoom, serverCrossSession, serverPkSession, type PkSession, type StartResult } from '@/lib/pk';

/** PKs this phone saw running: an ended one it never saw (I came in later) gets no result screen. */
const watched = new Set<string>();
/** The latest read per room: an older answer that comes back late doesn't undo a newer one. */
const seq = new Map<string, number>();
const next = (roomId: string) => {
  const n = (seq.get(roomId) ?? 0) + 1;
  seq.set(roomId, n);
  return n;
};

/**
 * How far the server's clock is ahead of this phone's, per room. Each answer measures it some milliseconds off (its way
 * here); within a second of the one held, that one stays, so the same PK read again is the same PK: every read moved its
 * times a little and drew the whole room again, every 10 seconds.
 */
const skews = new Map<string, number>();
function skewOf(roomId: string, now: string) {
  const s = Date.parse(now) - Date.now();
  const held = skews.get(roomId);
  if (held !== undefined && Math.abs(held - s) < 1000) return held;
  skews.set(roomId, s);
  return s;
}

function apply(roomId: string, r: api.ServerPkAnswer): PkSession | null {
  r.pk?.people.forEach((u) => rememberUser(u));
  const pk = r.pk ? serverPkSession(r.pk, toLocal, skewOf(roomId, r.now)) : null;
  if (pk && (pk.status === 'prep' || pk.status === 'active')) watched.add(pk.id);
  else if (pk && !watched.has(pk.id)) {
    markPkSeen(pk.id);
    markPkSeen(`${pk.id}:crowns`);
  }
  applyServerPk(roomId, pk);
  return pk;
}

/** Reads the room's PK from the server. Throws when it can't (offline): the store keeps what it last had. */
/** When each room's PK was last read, and that read's random spread (a gift's read keeps its distance: lib/live/pace pkGiftDelay). */
const lastRead = new Map<string, { at: number; r: number }>();
export async function refreshRoomPk(roomId: string) {
  lastRead.set(roomId, { at: Date.now(), r: Math.random() });
  const n = next(roomId);
  const r: api.ServerPkRead = await api.roomPk(roomId);
  if (seq.get(roomId) !== n) return;
  apply(roomId, r);
  // An older server sends no `cross`: what is held stays.
  if (r.cross !== undefined) applyCross(roomId, r.cross, r.now);
}

// --- Odalar arası PK ---------------------------------------------------------------------------------
/** An invite to this room that its staff may answer: from which room, how long, until when (this phone's clock). */
export type IncomingCrossPk = { id: string; fromRoomId: string; durationMin: number; expiresAt: number };
const incoming = new Map<string, IncomingCrossPk>();
const incomingListeners = new Set<() => void>();
let incomingVersion = 0;
function setIncoming(roomId: string, inv: IncomingCrossPk | null) {
  const held = incoming.get(roomId);
  if (inv ? JSON.stringify(held) === JSON.stringify(inv) : !held) return;
  if (inv) incoming.set(roomId, inv);
  else incoming.delete(roomId);
  incomingVersion++;
  incomingListeners.forEach((l) => l());
}
/** The cross-room PK invite waiting for this room's answer (null: none). The room screen shows it to its staff. */
export function useIncomingCrossPk(roomId: string): IncomingCrossPk | null {
  useSyncExternalStore(
    (l) => {
      incomingListeners.add(l);
      return () => void incomingListeners.delete(l);
    },
    () => incomingVersion,
    () => incomingVersion,
  );
  const inv = incoming.get(roomId) ?? null;
  // Its answer time runs out on the server with no packet: read the room's PK again right then.
  const expiresAt = inv?.expiresAt ?? 0;
  useEffect(() => {
    const ms = expiresAt - Date.now();
    if (!expiresAt || ms < 0 || ms > 2 ** 31 - 1) return;
    const t = setTimeout(() => refreshRoomPkSoon(roomId, 0), ms + 700);
    return () => clearTimeout(t);
  }, [roomId, expiresAt]);
  return inv;
}

/**
 * The room's cross-room PK into the store. Seen from the invited room, one that never started (an invite, declined
 * or expired, withdrawn) is no board and no result: only the staff's answer card while it waits.
 */
function applyCross(roomId: string, v: api.ServerCrossPk | null, now: string): PkSession | null {
  const skew = skewOf(roomId, now);
  v?.people.forEach((u) => rememberUser(u));
  // The other room's name and cover for the boards (this room's own read stays the room screen's).
  for (const r of [v?.red.room, v?.blue.room]) if (r && r.id !== roomId) roomOf(r);
  const invited = !!v && v.blue.room?.id === roomId;
  const waiting = invited && v.status === 'invite' && v.red.room ? v : null;
  setIncoming(roomId, waiting ? { id: waiting.id, fromRoomId: waiting.red.room!.id, durationMin: waiting.durationMin, expiresAt: Date.parse(waiting.inviteExpiresAt) - skew } : null);
  const quiet = invited && !v.startAt;
  const pk = v && !quiet ? serverCrossSession(v, toLocal, skew) : null;
  if (pk && (pk.status === 'invite' || pk.status === 'prep' || pk.status === 'active')) watched.add(pk.id);
  else if (pk && !watched.has(pk.id)) {
    markPkSeen(pk.id);
    markPkSeen(`${pk.id}:crowns`);
  }
  applyServerCrossPk(roomId, pk);
  return pk;
}

/** Rooms my room may invite (the server's list; `q`: a room's ID or part of its name). Read while the tab is open. */
export function useCrossPkRooms(roomId: string, enabled: boolean, query: string): { rooms: Room[] | null; failed: boolean } {
  const [state, setState] = useState<{ rooms: Room[] | null; failed: boolean }>({ rooms: null, failed: false });
  const q = query.trim();
  useEffect(() => {
    if (!enabled) return;
    let on = true;
    const t = setTimeout(
      () =>
        api.crossPkRooms(roomId, q).then(
          (list) => on && setState({ rooms: list.filter((r) => !r.closed).map(roomOf), failed: false }),
          () => on && setState((s) => ({ ...s, failed: true })),
        ),
      q ? 400 : 0,
    );
    return () => {
      on = false;
      clearTimeout(t);
    };
  }, [roomId, enabled, q]);
  return state;
}

/** Invites another room (owner and admins; the server checks both rooms, the blocks and that both are free). */
export async function inviteLiveCrossPk(roomId: string, toRoomId: string, durationMin: number): Promise<StartResult> {
  try {
    const r = await once(`xpk:${roomId}:${toRoomId}:${durationMin}`, (ref) => api.inviteCrossPk({ room: roomId, to: toRoomId, durationMin, ref }));
    next(roomId);
    const pk = applyCross(roomId, r.cross, r.now);
    return pk ? { ok: true, pk } : { ok: false, reason: 'Davet gönderilemedi. Tekrar dene.' };
  } catch (e) {
    if (e instanceof api.ApiError && e.status === 409) void refreshRoomPk(roomId).catch(() => {});
    return { ok: false, reason: message(e) };
  }
}

/** The invited room's staff accept or decline. */
export async function answerLiveCrossPk(roomId: string, id: string, accept: boolean): Promise<{ ok: true } | { ok: false; reason: string }> {
  try {
    const r = await api.answerCrossPk(roomId, id, accept);
    next(roomId);
    applyCross(roomId, r.cross, r.now);
    return { ok: true };
  } catch (e) {
    void refreshRoomPk(roomId).catch(() => {});
    return { ok: false, reason: message(e) };
  }
}

/** Either room's staff: withdraws or declines the invite, or ends the running PK early (no winner). */
export async function endLiveCrossPk(roomId: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  try {
    const r = await api.endCrossPk(roomId);
    next(roomId);
    applyCross(roomId, r.cross, r.now);
    return { ok: true };
  } catch (e) {
    void refreshRoomPk(roomId).catch(() => {});
    return { ok: false, reason: message(e) };
  }
}

const soon = soonByKey((roomId) => void refreshRoomPk(roomId).catch(() => {}));
/** A read soon; several asks before it make one read (a burst of gifts), and an earlier ask moves it up. */
export function refreshRoomPkSoon(roomId: string, ms = 400) {
  soon(roomId, ms);
}
/**
 * Someone's gift was announced while the room's PK runs. Every phone in the room hears every gift, so the read
 * keeps a few seconds from the last one and is spread at random (a 200-person room at a few gifts a second would
 * otherwise read the PK hundreds of times a second). In the background nobody looks: the fallback poll and the
 * return to the app read it.
 */
function refreshRoomPkAfterGift(roomId: string) {
  if (AppState.currentState !== 'active') return;
  const last = lastRead.get(roomId);
  soon(roomId, pkGiftDelay(Date.now(), last?.at ?? -Infinity, last?.r ?? Math.random()));
}

/** Takım PK: `out` the people on a mic the starter leaves out of both teams (they don't join later). */
export type LivePkStart = { roomId: string; durationMin: number } & ({ mode: 'solo'; participants: string[] } | { mode: 'team'; red: string[]; blue: string[]; out: string[] });

/** Starts the room's PK on the server (owner and admins; the server checks it and who is on a mic). */
export async function startLivePk(o: LivePkStart): Promise<StartResult> {
  const server = (list: string[]) => {
    const ids = list.map(toServer);
    return ids.every((x): x is string => x !== null) ? ids : null;
  };
  const people = o.mode === 'solo' ? [server(o.participants)] : [server(o.red), server(o.blue)];
  if (people.some((x) => x === null)) return { ok: false, reason: 'Mikrofondakilerden biri bulunamadı. Odaya yeniden girip tekrar dene.' };
  const [a, b] = people as string[][];
  // Someone left out whom this phone can't name to the server only misses being kept out: they may join later.
  const out = o.mode === 'team' ? o.out.map(toServer).filter((x): x is string => x !== null) : [];
  try {
    const r = await once(`pk:${o.roomId}`, (ref) =>
      api.startServerPk(o.mode === 'solo' ? { room: o.roomId, mode: 'solo', durationMin: o.durationMin, participants: a, ref } : { room: o.roomId, mode: 'team', durationMin: o.durationMin, red: a, blue: b, out, ref }),
    );
    next(o.roomId);
    const pk = apply(o.roomId, r);
    return pk ? { ok: true, pk } : { ok: false, reason: 'PK başlatılamadı. Tekrar dene.' };
  } catch (e) {
    // "Already one running": show it.
    if (e instanceof api.ApiError && e.status === 409) void refreshRoomPk(o.roomId).catch(() => {});
    return { ok: false, reason: message(e) };
  }
}

/** Cancels the room's running PK (owner and admins). */
export async function cancelLivePk(roomId: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  try {
    const r = await api.cancelServerPk(roomId);
    next(roomId);
    apply(roomId, r);
    return { ok: true };
  } catch (e) {
    void refreshRoomPk(roomId).catch(() => {});
    return { ok: false, reason: message(e) };
  }
}

/** I'm on a mic while the room's PK runs: I join it (the server checks my mic and picks my team). */
export async function joinLivePk(roomId: string): Promise<{ ok: true } | { ok: false; reason: string; status?: number }> {
  try {
    const r = await api.joinServerPk(roomId);
    next(roomId);
    apply(roomId, r);
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: message(e), status: e instanceof api.ApiError ? e.status : undefined };
  }
}

/** A team's size on the server (server/api/pk.mjs TEAM_MAX). */
const SERVER_TEAM_MAX = 8;
/** When to ask: my seat can reach the server a moment after I sit down, so a refusal is tried again a few times. */
const JOIN_WAITS = [800, 3_000, 8_000, 20_000];

/**
 * In a server room: while its PK runs (or counts down) and I'm on a mic but not in it (I took the mic after the start,
 * or the starter's phone didn't have me yet), this phone asks the server to let me join; the server checks my mic and
 * picks my team. Not for someone the starter left out, nor while both teams are full. Asked again when my mic or the
 * PK changes.
 */
export function useRoomPkJoin(roomId: string, enabled: boolean, pk: PkSession | null, seated: boolean) {
  const open = pk && pk.id.startsWith('SPK-') && (pk.status === 'prep' || pk.status === 'active') ? pk : null;
  const full = open?.mode === 'team' && open.teams.every((t) => t.members.length >= SERVER_TEAM_MAX);
  const wants = !!open && seated && !inRoomPk(open, 'me') && !open.out?.includes('me') && !full;
  const pkId = open?.id;
  useEffect(() => {
    if (!enabled || !wants) return;
    let on = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const attempt = (i: number) => {
      timer = setTimeout(
        () =>
          void joinLivePk(roomId).then((r) => {
            // Joined: the PK as read now has me, which ends this. No PK any more (404): nothing to join.
            if (on && !r.ok && r.status !== 404 && i + 1 < JOIN_WAITS.length) attempt(i + 1);
          }),
        JOIN_WAITS[i],
      );
    };
    attempt(0);
    return () => {
      on = false;
      clearTimeout(timer);
    };
  }, [roomId, enabled, wants, pkId]);
}

const OPEN_POLL_MS = 10_000;
const IDLE_POLL_MS = 30_000;

/**
 * Keeps the room's PK read while I'm in a server room. `pk` is the room's open PK as the screen has it (null:
 * none): its countdown and end are read again right when they pass.
 */
export function useRoomPkSync(roomId: string, enabled: boolean, pk: PkSession | null) {
  useEffect(() => {
    if (!enabled) return;
    void refreshRoomPk(roomId).catch(() => {});
    // Spread over a moment: every phone in the room hears the packet at once (lib/live/pace PK_GIFT_SPREAD_MS).
    const offPk = onServerPk(roomId, () => refreshRoomPkSoon(roomId, Math.round(Math.random() * PK_GIFT_SPREAD_MS)));
    // The server scores a gift in its own transaction, before it announces it: read the new score.
    const offGift = onSignal(roomId, (_from, msg) => {
      if (msg.t === 'gift' && pkOfRoom(roomId)) refreshRoomPkAfterGift(roomId);
    });
    // Back in the app: the score as it is now (the poll skips while in the background).
    const sub = AppState.addEventListener('change', (s) => s === 'active' && refreshRoomPkSoon(roomId, 0));
    return () => {
      offPk();
      offGift();
      sub.remove();
    };
  }, [roomId, enabled]);

  const open = pk && (pk.status === 'invite' || pk.status === 'prep' || pk.status === 'active') ? pk : null;
  // A cross-room invite's answer time runs out on the server with no packet: read it right then.
  const inviteAt = open?.status === 'invite' ? (open.inviteExpiresAt ?? 0) : 0;
  const startAt = open?.startAt ?? 0;
  const endAt = open?.endAt ?? 0;
  useEffect(() => {
    if (!enabled) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const poll = setInterval(() => AppState.currentState === 'active' && void refreshRoomPk(roomId).catch(() => {}), open ? OPEN_POLL_MS : IDLE_POLL_MS);
    // A little after the moment, so the server's clock has passed it too; spread, as every phone in the room has it.
    for (const at of [inviteAt, startAt, endAt]) {
      const ms = at - Date.now();
      if (at && ms > 0 && ms < 2 ** 31 - 1) timers.push(setTimeout(() => refreshRoomPkSoon(roomId, 0), ms + pkMomentDelay(Math.random())));
    }
    return () => {
      clearInterval(poll);
      timers.forEach(clearTimeout);
    };
    // `open` only matters as "is there one": its times are in the list.
  }, [roomId, enabled, !!open, inviteAt, startAt, endAt]); // eslint-disable-line react-hooks/exhaustive-deps
}
