-- Hoş geldin jetonu is a normal coin from 11 Dec 2026 (owners: "hoş geldin jetonu normal jeton olsun, insanlar deneme
-- yapmalı"): its own channel 'hosgeldin' (wallet.mjs), spent anywhere, gifts too; diamonds bought with it get the store
-- lock. The welcome lots already given (ref 'welcome:gift', still 'odul') become 'hosgeldin', so the coins people have now
-- can be gifted at once. The ledger rows stay as written (append-only; already sent to the finance panel as hos_geldin).
ALTER TABLE coin_lots DROP CONSTRAINT coin_lots_channel_check;
ALTER TABLE coin_lots ADD CONSTRAINT coin_lots_channel_check CHECK (channel IN
  ('google', 'apple', 'test', 'bonus', 'legacy', 'jeton_noktasi', 'toptan', 'bozdurma', 'cevir', 'kampanya', 'odul', 'ugurlu', 'canta', 'web', 'hosgeldin'));

UPDATE coin_lots SET channel = 'hosgeldin' WHERE ref = 'welcome:gift' AND channel = 'odul';
