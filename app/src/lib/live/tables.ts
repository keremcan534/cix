// Live mode (lib/live): the room's free game table on the server (server/api/tables.mjs). The server deals, checks every
// move and sends each phone its own view (packet 'gtable', lib/live/room-bus); this keeps the newest one per room for
// the chip in the room and the open table. While the table is open it is read again every 25 s and after the app comes
// back, which also tells the server someone is looking.
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import * as api from '@/lib/api';
import { message, rememberUser } from '@/lib/live';
import { onServerTable } from '@/lib/live/room-bus';
import { isNews, isSameTable, parseBrief, parsePacket, parseTable, type GameTable, type TableBrief } from '@/lib/tables/view';

export type RoomTable = { brief: TableBrief | null; table: GameTable | null; version: number };
const NONE: RoomTable = { brief: null, table: null, version: 0 };
const WATCH_EVERY_MS = 25_000;

const rooms = new Map<string, RoomTable>();
const listeners = new Set<() => void>();
const get = (roomId: string) => rooms.get(roomId) ?? NONE;
function put(roomId: string, next: RoomTable) {
  rooms.set(roomId, next);
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

const briefOf = (t: GameTable): TableBrief => ({
  game: t.game,
  status: t.status,
  seats: t.seats.length,
  people: t.seats.filter((s) => s && !s.bot).length,
  openedBy: t.openedBy,
});
/** A newer table wins; an answer that left before a packet came doesn't put an older one back, nor the same one again. */
function take(roomId: string, table: GameTable) {
  const cur = get(roomId);
  if (!isNews(cur.table, cur.version, table)) return;
  table.seats.forEach((s) => s?.id && rememberUser({ id: s.id, name: s.name, avatarUrl: s.avatarUrl }));
  put(roomId, { brief: briefOf(table), table, version: table.version });
}
function onPacket(roomId: string, raw: unknown) {
  const p = parsePacket(raw, Date.now());
  if (!p) return;
  if (p.table) return take(roomId, p.table);
  const cur = get(roomId);
  if (p.version < cur.version) return;
  put(roomId, { brief: p.brief ?? null, table: p.brief && isSameTable(cur.table, p.brief) ? cur.table : null, version: p.version });
}

/** The server's answer: the table and the brief, or that there is none. `asked`: the version when it was asked. */
function answer(roomId: string, r: api.TableAnswer, asked: number) {
  const table = parseTable(r.table, Date.now());
  if (table) return take(roomId, table);
  const cur = get(roomId);
  // A packet that came meanwhile is newer than this answer.
  if (cur.version > asked) return;
  const brief = parseBrief(r.brief);
  put(roomId, { brief, table: brief ? cur.table : null, version: cur.version });
}
async function read(roomId: string, watch: boolean) {
  const asked = get(roomId).version;
  answer(roomId, await api.roomTable(roomId, watch), asked);
}

export const useRoomTable = (roomId: string): RoomTable => useSyncExternalStore(subscribe, () => get(roomId), () => NONE);

/** In the room: hears the server's packets and reads once, a moment after coming in, whether there is a table. */
export function useRoomTableNews(roomId: string, on: boolean) {
  useEffect(() => {
    if (!on) return;
    const off = onServerTable(roomId, (raw) => onPacket(roomId, raw));
    // Not among the requests of the room's opening.
    const t = setTimeout(() => void read(roomId, false).catch(() => {}), 2_500);
    return () => {
      clearTimeout(t);
      off();
    };
  }, [roomId, on]);
}

/** The open table: kept fresh while it is on the screen. `error`: the last read failed; `read`: an answer came. */
export function useTableOpen(roomId: string, open: boolean) {
  const [error, setError] = useState<string | null>(null);
  const [answered, setAnswered] = useState(false);
  const reload = useCallback(
    () =>
      read(roomId, true).then(
        () => setError(null),
        (e: unknown) => setError(message(e)),
      ).finally(() => setAnswered(true)),
    [roomId],
  );
  useEffect(() => {
    if (!open) return;
    void reload();
    const t = setInterval(() => void reload(), WATCH_EVERY_MS);
    const s = AppState.addEventListener('change', (a) => {
      if (a === 'active') void reload();
    });
    return () => {
      clearInterval(t);
      s.remove();
    };
  }, [open, reload]);
  return { error, reload, read: answered };
}

/** One action; the sentence to show when it was refused, else null. */
export async function tableAct(roomId: string, action: api.TableAction, extra: api.TableExtra = {}): Promise<string | null> {
  const asked = get(roomId).version;
  try {
    const r = await api.roomTableAction(roomId, action, extra);
    if (r.table) answer(roomId, r, asked);
    else put(roomId, { brief: null, table: null, version: asked });
    return null;
  } catch (e) {
    void read(roomId, true).catch(() => {});
    return message(e);
  }
}

/** Whether I sit at the room's table now (read when asked: nothing is drawn again for it). */
export const atTableOf = (roomId: string) => (get(roomId).table?.mySeat ?? -1) >= 0;

/** Leaving the room: gets up from its table too (a bot plays the hand out). */
export function leaveTableOf(roomId: string) {
  const t = get(roomId).table;
  if (rooms.delete(roomId)) listeners.forEach((l) => l());
  if (t && t.mySeat >= 0) void api.roomTableAction(roomId, 'leave').catch(() => {});
}
