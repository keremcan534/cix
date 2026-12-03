-- Penguen goes on sale (owners, 3 Dec 2026): its missing animations are drawn, so it is no longer "Yakında" (emoji.mjs
-- packSoon). On a server already in use the switch is written with a new rev, so the phones read the catalog again and a
-- "Yakında" saved earlier in Yönetim › Emojiler is lifted; its price, name and place stay. A new server needs no row.
INSERT INTO emoji_packs (id, builtin, soon) SELECT 'penguen', true, false WHERE EXISTS (SELECT 1 FROM users WHERE created_at < now() - interval '1 hour')
ON CONFLICT (id) DO UPDATE SET soon = false, rev = nextval('emoji_rev'), updated_at = now();
