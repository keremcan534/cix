-- Undo of 349_match_ring_cards.sql: the cards given to men and the choice not to get them go.
ALTER TABLE privacy_settings DROP COLUMN IF EXISTS match_cards;
DROP TABLE IF EXISTS match_ring_cards;
DELETE FROM schema_migrations WHERE name = '349_match_ring_cards.sql';
