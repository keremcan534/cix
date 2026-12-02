// Cilveli Mod in a server room (server/api/cilve.mjs): the server counts each person's gift coins in the room today
// and the room screen shows them under the mics. Read on entering, when the server announces a change
// ({ type: 'cilve' }), shortly after a gift is announced, when a PK starts or ends (the values count from the PK's
// start while it runs), and every few seconds as a fallback. Sohbeti temizle is here too: the server tells every
// phone in the room to empty its chat (lib/live/room-bus onServerChatClear).
import { useEffect, useSyncExternalStore } from 'react';

import * as api from '@/lib/api';
import { CILVE_OFF, parseCilve, type Cilve } from '@/lib/cilve';
import { message, toLocal } from '@/lib/live';
import { onServerCilve, onSignal } from '@/lib/live/room-bus';
import { everyWhileActive } from '@/lib/live/while-active';

const ON_POLL_MS = 15_000;
const OFF_POLL_MS = 60_000;
/** After a gift: a moment, so many gifts in a row are one read. */
const GIFT_DELAY_MS = 800;

const store = new Map<string, Cilve>();
const listeners = new Set<() => void>();
let version = 0;
const seq = new Map<string, number>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();

function put(roomId: string, c: Cilve) {
  const held = store.get(roomId);
  if (held && JSON.stringify(held) === JSON.stringify(c)) return;
  store.set(roomId, c);
  version++;
  listeners.forEach((l) => l());
}
function take(roomId: string, raw: unknown) {
  const c = parseCilve(raw, toLocal);
  if (c) put(roomId, c);
}

/** Reads the room's Cilveli Mod; a failure (offline) keeps what was there. */
export async function refreshCilve(roomId: string) {
  const n = (seq.get(roomId) ?? 0) + 1;
  seq.set(roomId, n);
  const r = await api.roomCilve(roomId);
  if (seq.get(roomId) === n) take(roomId, r);
}
function soon(roomId: string, ms = GIFT_DELAY_MS) {
  if (timers.has(roomId)) return;
  timers.set(
    roomId,
    setTimeout(() => {
      timers.delete(roomId);
      void refreshCilve(roomId).catch(() => {});
    }, ms),
  );
}

/** The room's Cilveli Mod as last read (off until then), kept fresh while `enabled`. `pkKey` changes when a PK starts or ends. */
export function useRoomCilve(roomId: string, enabled: boolean, pkKey: string): Cilve {
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => version,
    () => version,
  );
  const c = (enabled && store.get(roomId)) || CILVE_OFF;
  useEffect(() => {
    if (!enabled) return;
    void refreshCilve(roomId).catch(() => {});
    const offCilve = onServerCilve(roomId, () => soon(roomId, 0));
    const offGift = onSignal(roomId, (_from, msg) => {
      if (msg.t === 'gift' && store.get(roomId)?.on) soon(roomId);
    });
    return () => {
      offCilve();
      offGift();
    };
  }, [roomId, enabled]);
  const on = c.on;
  useEffect(() => {
    if (!enabled) return;
    return everyWhileActive(() => void refreshCilve(roomId).catch(() => {}), on ? ON_POLL_MS : OFF_POLL_MS);
  }, [roomId, enabled, on]);
  // A PK started or ended: the values count from another moment now.
  useEffect(() => {
    if (enabled && on) soon(roomId, 1_000);
  }, [roomId, enabled, on, pkKey]);
  return c;
}

type Result = { ok: true } | { ok: false; reason: string };
const fail = (e: unknown): Result => ({ ok: false, reason: message(e) });

/** Switches the room's Cilveli Mod (the room's staff). */
export async function setCilve(roomId: string, on: boolean): Promise<Result> {
  try {
    take(roomId, await api.setRoomCilve(roomId, on));
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
/** "Cilveyi sıfırla": the person counts from zero again (the room's staff). `user`: their server id. */
export async function resetCilve(roomId: string, user: string): Promise<Result> {
  try {
    take(roomId, await api.resetRoomCilve(roomId, user));
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
/** Sohbeti temizle for everyone in the room (the room's staff). */
export async function clearChatForAll(roomId: string): Promise<Result> {
  try {
    await api.clearRoomChat(roomId);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
