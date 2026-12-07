-- Oda açma izni (owners, 5 Dec 2026): staff let one person, by their ID, open a room of their own without the
-- Cömertlik level (rooms.mjs mayOpenRoom), e.g. the management's support room. Set in the panel's Oda sıralaması
-- (room-rank.mjs); taking it back deletes the row (audit_events keeps both).
CREATE TABLE IF NOT EXISTS room_open_grants (
  user_id    uuid PRIMARY KEY REFERENCES users(id),
  note       text NOT NULL DEFAULT '' CHECK (char_length(note) <= 200),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
