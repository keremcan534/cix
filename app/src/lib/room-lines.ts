// Şikâyet edilen satırlar (owners, 25 Dec 2026: "kişi satırı seçsin"): room chat lives only on the phones that were
// there, so a person reported from somewhere else (their profile, a chat) can still be reported for what they wrote in
// the room I am in, or left a moment ago. components/room/live-room hands its chat here; components/report-sheet reads
// it. Nothing is stored: it is gone with the app. Pure (no React), for the node tests.
import type { PersonLine } from '@/lib/line-report';

/** How long after leaving a room its lines can still be picked. */
export const ROOM_LINES_KEEP_MS = 30 * 60_000;

type Source = { room: string; lines: (userId: string) => PersonLine[]; left: number | null };
let last: Source | null = null;

/** The room on screen (its server id) and how to read someone's lines in it. Returns what to call on leaving it. */
export function keepRoomLines(room: string, lines: Source['lines']): (now?: number) => void {
  const mine: Source = { room, lines, left: null };
  last = mine;
  return (now = Date.now()) => {
    mine.left = now;
  };
}

/** What `userId` wrote in the room I am in or just left; null when nothing. */
export function lastRoomLines(userId: string, now = Date.now()): { room: string; lines: PersonLine[] } | null {
  if (!last || (last.left !== null && now - last.left > ROOM_LINES_KEEP_MS)) return null;
  const lines = last.lines(userId);
  return lines.length ? { room: last.room, lines } : null;
}
