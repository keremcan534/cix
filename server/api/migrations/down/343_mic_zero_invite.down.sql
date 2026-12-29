-- Undo of 343_mic_zero_invite.sql: invites to mic 0 go (they live for an hour at most) and are refused again.
DELETE FROM room_mic_invites WHERE seat = 0;
ALTER TABLE room_mic_invites DROP CONSTRAINT IF EXISTS room_mic_invites_seat_check;
ALTER TABLE room_mic_invites ADD CONSTRAINT room_mic_invites_seat_check CHECK (seat BETWEEN 1 AND 99);
DELETE FROM schema_migrations WHERE name = '343_mic_zero_invite.sql';
