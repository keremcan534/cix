-- Davetle mikrofona çıkan (mic-guests.mjs): whom the room's staff put on a mic (an invite, a move, up from the mic
-- queue). While they are on it they may speak in a room whose mics are for its members, without being one. The row goes
-- when they come off the mic or leave the room. Older code never reads the table.
CREATE TABLE IF NOT EXISTS room_mic_guests (
  room_id    uuid NOT NULL REFERENCES rooms(id),
  user_id    uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, user_id)
);
