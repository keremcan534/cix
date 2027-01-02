// Seviye kutlaması on this phone (lib/room-level-news-core): a room reaching a high level joins the banner line of the
// room I am in, once per room and level.
import { announceRoomLevel } from '@/lib/broadcast';
import type { LineEvent } from '@/lib/live/line-events';
import { roomLevelOfLine } from '@/lib/room-level-news-core';

const seen: string[] = [];

/** A live line event: a room's new level joins the banners. True when it was one. */
export function takeRoomLevelEvent(e: LineEvent): boolean {
  if (e.type !== 'room_level') return false;
  const n = roomLevelOfLine(e);
  const key = n && `${n.room.id}:${n.level}`;
  if (!n || !key || seen.includes(key)) return true;
  seen.push(key);
  if (seen.length > 200) seen.shift();
  announceRoomLevel(n);
  return true;
}
