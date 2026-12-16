-- "Sessiz ziyaret" becomes a choice (owners, 16 Dec 2026): on for everyone at first, so a VIP 7 (or Rütbe) account
-- keeps today's silent visits until it turns them off in Ayarlar › Gizlilik. Without the right the choice does nothing.
ALTER TABLE privacy_settings ADD COLUMN IF NOT EXISTS silent_visit boolean NOT NULL DEFAULT true;
