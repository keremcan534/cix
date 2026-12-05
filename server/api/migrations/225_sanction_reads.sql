-- Reads of user_sanctions that run all the time (perf audit, Dec 2026). The table only grows: a mute that ran out
-- keeps status 'active' (014_sanctions.sql), and its indexes start with the person, so these read every row.
--
-- A room's mutes list (GET /api/rooms/mutes): the phones of the room's staff read it on entry, every minute and after
-- each room announcement. By room and end: the running ones (no end, or an end still ahead) are two index ranges,
-- without the room's history of ended mutes.
CREATE INDEX IF NOT EXISTS user_sanctions_room ON user_sanctions (room_id, expires_at) WHERE status = 'active' AND room_id IS NOT NULL;
-- The minute sweep of mutes that just ran out (sanctions.mjs sweep: the voice permission comes back).
CREATE INDEX IF NOT EXISTS user_sanctions_ends ON user_sanctions (expires_at) WHERE status = 'active';
-- The minute sweep of new account bans (live.mjs voiceSweep). The ban check every request makes (core.mjs liveBan)
-- uses it too: its device-ban side asks by type alone, for which it read the whole of user_sanctions_live.
CREATE INDEX IF NOT EXISTS user_sanctions_type_start ON user_sanctions (sanction_type, start_at) WHERE status = 'active';
