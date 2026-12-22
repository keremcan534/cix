-- Yörünge, Tek / Çift (orbit.mjs, docs/YORUNGE.md; owners, 22 Dec 2026): a person may take two fuels into one round that
-- fly on their own, each with its own amount, automatic escape and outcome. seat: 0 the first (everything so far), 1 the
-- second. In the wallet the second one is a round of its own (r<round>.2), so the two never settle each other.
ALTER TABLE orbit_fuel ADD COLUMN seat smallint NOT NULL DEFAULT 0 CHECK (seat IN (0, 1));

-- The game's new icon (owners, 22 Dec 2026). A new name: the app keeps a picture it has already loaded from an address.
UPDATE provider_games SET icon = 'https://similarclub.online/yorunge/img/ikon-2.webp'
  WHERE id = 'yorunge' AND icon = 'https://similarclub.online/yorunge/img/ikon.webp';
