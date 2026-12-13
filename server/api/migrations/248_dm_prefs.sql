-- Mesajlar, 13 Dec 2026: what each person did to their own chat list (owners: "sohbet sabitleme, mesajlar bölümünden
-- silme, toplu silme ve işaretleyerek silme"). Only mine: the other person's list and history stay as they are.
--   pinned_at     the chat sits at the top of my list (newest pin first), at most 5 (messages.mjs PIN_MAX)
--   cleared_upto  I deleted the chat: lines up to this message id no longer show to me; a newer one brings the chat
--                 back with only what came after. The lines themselves stay (money, reports and holds read them).
CREATE TABLE IF NOT EXISTS dm_prefs (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  peer uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  pinned_at timestamptz,
  cleared_upto bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, peer)
);
