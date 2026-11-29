-- Özel oda karşılama mesajı (the owners' Rütbe şartnamesi §23; rank-room-welcome.mjs): one welcome per room owner
-- (rooms reopen as new rows; the welcome stays with the owner, as Oda süslemesi does), written by the owner or a Süper
-- Yönetici whose Rütbe gives the right (`author_id`); it shows only while the author still may give it. The showings
-- (`rank_room_welcome_seen`) keep the repeat limit: one newcomer sees it once every `repeatHours`. Going back: drop both.
CREATE TABLE rank_room_welcomes (
  owner_id uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  text text NOT NULL CHECK (char_length(text) BETWEEN 1 AND 300),
  enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rank_room_welcomes_author ON rank_room_welcomes (author_id);

CREATE TABLE rank_room_welcome_seen (
  owner_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  seen_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, user_id)
);
CREATE INDEX rank_room_welcome_seen_at ON rank_room_welcome_seen (seen_at);
