-- Undo of 245_tingu.sql: game wins' lots become legacy coins, then the channel, the player numbers and the columns go.
UPDATE coin_lots SET channel = 'legacy' WHERE channel = 'oyun';
ALTER TABLE coin_lots DROP CONSTRAINT coin_lots_channel_check;
ALTER TABLE coin_lots ADD CONSTRAINT coin_lots_channel_check CHECK (channel IN
  ('google', 'apple', 'test', 'bonus', 'legacy', 'jeton_noktasi', 'toptan', 'bozdurma', 'cevir', 'kampanya', 'odul', 'ugurlu', 'canta', 'web', 'hosgeldin', 'davet'));
DROP SEQUENCE IF EXISTS game_wallet_incr;
DROP TABLE IF EXISTS game_players;
ALTER TABLE provider_games DROP COLUMN IF EXISTS launch_url;
ALTER TABLE game_providers DROP COLUMN IF EXISTS ips;
ALTER TABLE game_providers DROP CONSTRAINT IF EXISTS game_providers_secret_check;
ALTER TABLE game_providers ADD CONSTRAINT game_providers_secret_check CHECK (char_length(secret) >= 32) NOT VALID;
ALTER TABLE game_providers DROP COLUMN IF EXISTS kind;
