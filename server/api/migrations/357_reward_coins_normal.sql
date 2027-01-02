-- Görev ödülü and Aile sandığı coins are normal coins from 2 Jan 2027 (owners: people who gifted with them were told
-- "Ödül jetonları sadece mağazada kullanılır"; like the welcome and invite coins, 240 and 244): their own channel 'gorev'
-- (wallet.mjs), spent anywhere, gifts too; diamonds bought with it get the store lock. Every 'odul' lot left is one of
-- these (or such a coin given back by a refund), so all of them move and the coins people have now work at once. The
-- ledger rows stay as written (append-only; already sent to the finance panel).
ALTER TABLE coin_lots DROP CONSTRAINT coin_lots_channel_check;
ALTER TABLE coin_lots ADD CONSTRAINT coin_lots_channel_check CHECK (channel IN
  ('google', 'apple', 'test', 'bonus', 'legacy', 'jeton_noktasi', 'toptan', 'bozdurma', 'cevir', 'kampanya', 'odul', 'ugurlu', 'canta', 'web', 'hosgeldin', 'davet', 'oyun', 'tanitim', 'gorev'));

UPDATE coin_lots SET channel = 'gorev' WHERE channel = 'odul';
