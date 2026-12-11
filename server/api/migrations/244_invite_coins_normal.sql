-- Davet ödülü is a normal coin from 12 Dec 2026 (owners: like the welcome coins, 240): its own channel 'davet'
-- (wallet.mjs), spent anywhere, gifts too; diamonds bought with it get the store lock. The invite lots already given
-- (refs 'invite:inviter:…' and 'invite:invitee:…', still 'odul') become 'davet', so the coins people have now can be
-- gifted at once. The ledger rows stay as written (append-only; already sent to the finance panel as davet_odulu).
ALTER TABLE coin_lots DROP CONSTRAINT coin_lots_channel_check;
ALTER TABLE coin_lots ADD CONSTRAINT coin_lots_channel_check CHECK (channel IN
  ('google', 'apple', 'test', 'bonus', 'legacy', 'jeton_noktasi', 'toptan', 'bozdurma', 'cevir', 'kampanya', 'odul', 'ugurlu', 'canta', 'web', 'hosgeldin', 'davet'));

UPDATE coin_lots SET channel = 'davet' WHERE channel = 'odul' AND (ref LIKE 'invite:inviter:%' OR ref LIKE 'invite:invitee:%');
