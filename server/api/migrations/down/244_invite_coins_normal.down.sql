-- Undo of 244_invite_coins_normal.sql: invite lots are reward coins again (the shop only), then the channel goes.
UPDATE coin_lots SET channel = 'odul' WHERE channel = 'davet';
ALTER TABLE coin_lots DROP CONSTRAINT coin_lots_channel_check;
ALTER TABLE coin_lots ADD CONSTRAINT coin_lots_channel_check CHECK (channel IN
  ('google', 'apple', 'test', 'bonus', 'legacy', 'jeton_noktasi', 'toptan', 'bozdurma', 'cevir', 'kampanya', 'odul', 'ugurlu', 'canta', 'web', 'hosgeldin'));
