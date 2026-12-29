-- Mic 0, the room owner's (owners, 30 Dec 2026): staff may invite someone to it, and an invite for any mic may be
-- taken there, unless the owner keeps it (room-rules.mjs micFor). The table still refused it and the invite failed.
ALTER TABLE room_mic_invites DROP CONSTRAINT IF EXISTS room_mic_invites_seat_check;
ALTER TABLE room_mic_invites ADD CONSTRAINT room_mic_invites_seat_check CHECK (seat BETWEEN 0 AND 99);
