-- Which room someone is in now, asked by the person (perf audit, Dec 2026): a profile or person card's "Şu an odada"
-- (presence-room.mjs), a look change (live.mjs voiceRoomsOf), a mute or ban taking effect (sanctions.mjs), a couple's
-- room (relationship-room.mjs), an invitee's first room (referrals.mjs) and each member of the agency and family lists
-- (agency-chat.mjs, family-more.mjs). room_presence's key starts with the room, so each of these read every row of
-- everyone in a room: 2-7 ms with 30k people in rooms, 2 s for a list of 200 members. One index entry per join.
CREATE INDEX IF NOT EXISTS room_presence_identity ON room_presence (identity);
