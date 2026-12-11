-- Undo of 241_sansli_hediye.sql: the three tables go again (with whatever was sent meanwhile; take a backup first).
-- The coins already paid as rewards stay with their owners (coin lots 'ugurlu', ledger rows). A stored
-- lucky_gifts_on row stays in live_settings (append-only); a server without the key ignores it.
DROP TABLE IF EXISTS lucky_sends;
DROP TABLE IF EXISTS lucky_config;
DROP TABLE IF EXISTS lucky_art;
DROP SEQUENCE IF EXISTS lucky_art_rev;
