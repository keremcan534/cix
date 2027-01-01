// Seviye kutlaması (owners, 1 Jan 2027): a room that reaches a high level is told to everyone with the app open, as a
// banner over the room they are in. From which level on: the panel's Oda seviyeleri (right:celebrate; closed until the
// owners open it). Who hears it: the live lines of an app that shows it (live-line.mjs lineRoomLevel), less those in a
// block either way with the owner.
//
// Told only when anyone could see the room: open, not resting, not for its members only, no password, and its owner
// hides neither their name nor the room they are in (as global-gifts.mjs names a room). A test account's never is.
//
// The event: { type: 'room_level', level, name (the level's), room: { id, title } }.
import { db } from './core.mjs';
import { notCrew } from './crew-rule.mjs';
import { roomDoc, roomOpens } from './levels.mjs';
import { lineRoomLevel, roomLevelListeners } from './live-line.mjs';

/** `owner`'s room has just reached `level`. Best effort and never throws: the gift that did it is paid by now. */
export async function celebrateRoomLevel(owner, level) {
  try {
    if (!roomOpens('right:celebrate', level)) return false;
    const ids = roomLevelListeners();
    if (!ids.length) return false;
    const room = (
      await db.query(
        `SELECT r.id, r.title FROM rooms r JOIN users u ON u.id = r.owner LEFT JOIN privacy_settings p ON p.user_id = u.id
          WHERE r.owner = $1 AND r.closed_at IS NULL AND r.paused_at IS NULL AND r.password_hash IS NULL AND r.room_type <> 'private'
            AND u.deleted_at IS NULL AND NOT coalesce(p.global_hide_name, false) AND coalesce(p.show_current_room, true) AND ${notCrew('r.owner')}
          LIMIT 1`,
        [owner],
      )
    ).rows[0];
    if (!room) return false;
    const r = await db.query(
      `SELECT x.id FROM unnest($1::uuid[]) AS x(id)
        WHERE NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker = x.id AND b.blocked = $2) OR (b.blocked = x.id AND b.blocker = $2))`,
      [ids, owner],
    );
    const name = roomDoc().levels[level - 1]?.name ?? '';
    lineRoomLevel(r.rows.map((x) => x.id), JSON.stringify({ type: 'room_level', level, name, room: { id: room.id, title: String(room.title ?? '').slice(0, 80) } }));
    return true;
  } catch (e) {
    console.error('room level celebration', String(e?.message ?? e).slice(0, 200));
    return false;
  }
}
