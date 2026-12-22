-- Undo of 314_orbit_seat.sql. Every fuel must be settled first (stop the API, start the old one after): an unsettled
-- second fuel would be paid under the first one's round.
ALTER TABLE orbit_fuel DROP COLUMN IF EXISTS seat;
UPDATE provider_games SET icon = 'https://similarclub.online/yorunge/img/ikon.webp'
  WHERE id = 'yorunge' AND icon = 'https://similarclub.online/yorunge/img/ikon-2.webp';
