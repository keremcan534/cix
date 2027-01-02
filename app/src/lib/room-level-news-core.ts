// Seviye kutlaması (server/api/room-celebrate.mjs; owners, 1 Jan 2027): a room that reached a high level is told on the
// live line (opened with ?roomlevel=1, lib/api LIVE_LINE) and joins the banner line of the room I am in
// (lib/live/room-level-news, components/fx/room-level-banner). Pure: the parsing, for the unit tests.

export type RoomLevelNews = {
  level: number;
  /** The level's name as the panel has it ("Kudret"). */
  name: string;
  room: { id: string; title: string };
};
const SERVER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() && v.length <= max ? v.replace(/\s+/g, ' ').trim() : null);

/** A 'room_level' line event as the phone shows it; null for any other event or a malformed one. */
export function roomLevelOfLine(e: unknown): RoomLevelNews | null {
  const x = obj(e);
  if (x.type !== 'room_level') return null;
  const level = typeof x.level === 'number' && Number.isSafeInteger(x.level) && x.level >= 1 && x.level <= 15 ? x.level : null;
  const r = obj(x.room);
  const title = text(r.title, 80);
  if (!level || !title || typeof r.id !== 'string' || !SERVER_ID.test(r.id)) return null;
  return { level, name: text(x.name, 40) ?? '', room: { id: r.id, title } };
}
