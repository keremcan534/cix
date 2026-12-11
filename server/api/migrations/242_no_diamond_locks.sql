-- Kilitli elmas kalkıyor (owners, 11 Dec 2026: "kilitli elmas olmasın herkes normal elmas görsün coins bank alınan veya
-- google play'den yüklenen"). New coins get no lock (wallet.mjs LOCK_HOURS, 0 by default); this frees what is locked
-- now: every open lock opens at once, and the coins people still hold lose their lock, so what they gift later is free
-- too. The lock rows stay (a store refund still finds the gifts its coins made and names who kept the diamonds).
UPDATE diamond_locks SET unlock_at = now() WHERE status = 'active' AND unlock_at > now();
UPDATE coin_lots SET lock_hours = 0 WHERE lock_hours > 0;

-- With no lock a store refund mostly can't take the gifts' diamonds back, so staff follow every refund up by hand
-- (owners: "iade edince biz görelim kişi ile iletişime geçelim"): when someone reached the buyer, who, and a note
-- (refunds.mjs İade edenler).
ALTER TABLE purchases ADD COLUMN refund_contacted_at timestamptz,
                      ADD COLUMN refund_contacted_by uuid REFERENCES users(id),
                      ADD COLUMN refund_contact_note text CHECK (char_length(refund_contact_note) <= 500);
