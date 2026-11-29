-- Kademe eşyaları (the owners' decisions 2 and 10, 29 Nov 2026; rank-privileges.mjs, docs/RUTBE_MOTORU.md "Faz 8"):
-- which Mağaza item (Yönetim › Mağaza: a frame, a mic effect, an entry effect) each Rütbe tier wears for its frame,
-- mic effect and entry animation rights. A right is "Yakında" until staff link an item to a tier here. A tier without
-- its own link wears the nearest lower tier's. Staff only (audit_events); going back: drop the table.
CREATE TABLE rank_items (
  privilege text NOT NULL CHECK (privilege IN ('RANK_AVATAR_FRAME', 'RANK_MIC_EFFECT', 'RANK_ENTRY_EFFECT')),
  tier smallint NOT NULL CHECK (tier BETWEEN 1 AND 5),
  sku text NOT NULL CHECK (char_length(sku) BETWEEN 1 AND 80),
  actor uuid REFERENCES users (id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (privilege, tier)
);
