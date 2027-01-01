// Server room moderation (lib/live) for the room screen: who runs the room, who is kept out, whose mic a room
// mute switched off, and the staff actions the server checks and carries out (server/api/rooms.mjs): kick and
// blacklist, admins (and which of them are Süper Yönetici), taking someone off a mic or moving them, locking a
// mic, the mic queue. Nothing here changes the room on this phone alone: the screen follows what the server
// answers and what LiveKit then shows every phone (the room metadata, lib/live/room-bus).
//
// Ranks (the server checks them): Oda sahibi > Süper Yönetici > Yönetici > everyone else; nobody acts on their
// own rank or higher. The Süper Yönetici also changes the room's name and bulletin. A DJ (server/api/music.mjs)
// is no rank: the owner names them, and they only play music in the room (lib/live/music).
import { useCallback, useEffect, useState } from 'react';

import { apiRequest, roomMutes } from '@/lib/api';
import { rememberUser, toLocal } from '@/lib/live';
import { onServerRoom } from '@/lib/live/room-bus';
import { everyWhileActive } from '@/lib/live/while-active';

type StaffAnswer = {
  owner: string;
  admins: { id: string; name: string; avatarUrl?: string | null; super?: boolean }[];
  djs?: { id: string; name: string; avatarUrl?: string | null }[];
  bans?: { userId: string; name: string; avatarUrl?: string | null; until: string | null }[];
};
/** Someone kept out of the room: `until` in ms, null = the room's blacklist. */
export type StaffBan = { uid: string; name: string; until: number | null };
/** `tap`: my own press, not the app's seating the owner on entry (server/api/rooms.mjs ownerEntry). `bump` (the owner taking the crowned mic 0 someone sits on): the free mic that person goes to (lib/crown-seat bumpMic). */
export type SeatAction = { action: 'take'; seat: number; tap?: true; bump?: number } | { action: 'leave' } | { action: 'remove'; user: string } | { action: 'move'; user: string; seat: number; /** Making room for a layout of this many mics. */ mics?: number } | { action: 'lock' | 'unlock'; seat: number };

/** `room` is the server room's id; `user` a server user id. */
export const roomStaff = (room: string) => apiRequest<StaffAnswer>('GET', `/api/rooms/staff?room=${encodeURIComponent(room)}`);
/** Kick for `minutes`, or the blacklist with `minutes` null (owner and admins; admins not on admins). */
export const roomBan = (room: string, user: string, minutes: number | null) => apiRequest<{ until: string | null }>('POST', '/api/rooms/ban', { room, user, minutes });
export const roomUnban = (room: string, user: string) => apiRequest<{ banned: false }>('POST', '/api/rooms/unban', { room, user });
/** Owner only. `superAdmin` true/false makes them Süper Yönetici or a plain Yönetici; left out keeps it. */
export const roomSetAdmin = (room: string, user: string, admin: boolean, superAdmin?: boolean) =>
  apiRequest<{ admin: boolean; super: boolean }>('POST', '/api/rooms/admin', { room, user, admin, ...(superAdmin === undefined ? {} : { super: superAdmin }) });
/** Owner only: make someone the room's DJ or take it back (not an admin; as many as the room's level allows). */
export const roomSetDj = (room: string, user: string, dj: boolean) => apiRequest<{ dj: boolean }>('POST', '/api/rooms/dj', { room, user, dj });
export const roomSeat = (room: string, body: SeatAction) => apiRequest<{ done?: boolean; lockedSeats?: number[]; seat?: number | null }>('POST', '/api/rooms/seat', { room, ...body });
/**
 * The mic queue: `join` / `leave` my own hand (join only while the room has the queue on); `approve` puts a
 * waiting person (server id) on `seat`, `reject` takes them out (staff). Answers who waits now (server ids).
 */
export type QueueAction = { action: 'join' | 'leave' } | { action: 'approve'; user: string; seat: number } | { action: 'reject'; user: string };
export const roomQueue = (room: string, body: QueueAction) => apiRequest<{ queue: string[] }>('POST', '/api/rooms/queue', { room, ...body });

export type RoomStaff = {
  /** Local ids (lib/live toLocal) of the room's admins, Süper Yönetici first. */
  admins: string[];
  /** The admins who are Süper Yönetici (local ids). */
  superAdmins: string[];
  /** The room's DJs (local ids): they play music and nothing else. */
  djs: string[];
  /** Only for the owner and admins; null for everyone else (the server doesn't tell them). */
  bans: StaffBan[] | null;
  /** Local id → the room voice mute's sanction id, for lifting it (owner and admins only). */
  voiceMutes: Map<string, number>;
};
const NONE: RoomStaff = { admins: [], superAdmins: [], djs: [], bans: null, voiceMutes: new Map() };

export function staffFrom(s: StaffAnswer, mutes: { id: number; type: string; userId: string }[]): RoomStaff {
  const voiceMutes = new Map<string, number>();
  for (const m of mutes) if (m.type === 'mute_room_voice' && !voiceMutes.has(toLocal(m.userId))) voiceMutes.set(toLocal(m.userId), m.id);
  return {
    admins: s.admins.map((a) => toLocal(a.id)),
    superAdmins: s.admins.filter((a) => a.super).map((a) => toLocal(a.id)),
    djs: (s.djs ?? []).map((d) => toLocal(d.id)),
    bans: s.bans ? s.bans.map((b) => ({ uid: toLocal(b.userId), name: b.name, until: b.until === null ? null : Date.parse(b.until) })) : null,
    voiceMutes,
  };
}

/** The room's staff from the server, read on entry, when the server says it changed, every minute and after a staff action (`reload`). */
export function useRoomStaff(roomId: string, enabled: boolean) {
  const [staff, setStaff] = useState<RoomStaff>(NONE);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  useEffect(() => {
    if (!enabled) return;
    let on = true;
    const load = async () => {
      try {
        const s = await roomStaff(roomId);
        s.admins.forEach((a) => rememberUser(a));
        s.djs?.forEach((d) => rememberUser(d));
        // The face comes along (Güncelleme 7, item 1): an older server sends none, and rememberUser keeps what we knew.
        s.bans?.forEach((b) => rememberUser({ id: b.userId, name: b.name, avatarUrl: b.avatarUrl }));
        // Mutes are for staff only, like the bans.
        const mutes = s.bans ? await roomMutes(roomId).catch(() => []) : [];
        mutes.forEach((m) => rememberUser({ id: m.userId, name: m.userName, avatarUrl: m.userAvatar }));
        if (on) setStaff(staffFrom(s, mutes));
      } catch {
        // Offline or the room closed: keep what we last knew; the next read tries again.
      }
    };
    void load();
    const stop = everyWhileActive(() => void load(), 60_000);
    // The server says so the moment someone is made an admin or DJ, kept out or muted (server/api/rooms.mjs): the
    // new rank is on every phone at once, not at its next read.
    const off = onServerRoom(roomId, () => void load());
    return () => {
      on = false;
      stop();
      off();
    };
  }, [roomId, enabled, tick]);
  return { ...staff, reload };
}

/** "12 dk", "3 sa", "2 gün" left, or "sınırsız" for the blacklist. */
export function banLeft(until: number | null, now = Date.now()) {
  if (until === null) return 'sınırsız';
  const min = Math.max(1, Math.ceil((until - now) / 60_000));
  if (min < 60) return `${min} dk`;
  if (min < 24 * 60) return `${Math.ceil(min / 60)} sa`;
  return `${Math.ceil(min / (24 * 60))} gün`;
}
