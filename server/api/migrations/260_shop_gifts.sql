-- Mağaza hediyesi (economy.mjs POST /api/shop/gift, docs/CANTA.md): someone buys a shop item for another person; it
-- goes into the recipient's Çantam (entitlements source 'gift', `giver` the payer). The payer's coins are spent like a
-- shop buy (ledger, their own ref); the recipient earns nothing (no diamonds, no Yankı, no agency or host income: the
-- owners, 15 Dec 2026). The item row's ref is the server's `gift:<payer>:<payer's ref>`, so a phone's ref never meets it.
ALTER TABLE entitlements DROP CONSTRAINT IF EXISTS entitlements_source_check;
ALTER TABLE entitlements ADD CONSTRAINT entitlements_source_check
  CHECK (source IN ('buy', 'bridge', 'migrate', 'admin', 'event', 'task', 'level', 'rocket', 'role', 'gift'));
ALTER TABLE entitlements ADD COLUMN giver uuid REFERENCES users(id);
ALTER TABLE entitlements ADD COLUMN note text CHECK (char_length(note) <= 60);
ALTER TABLE entitlements ADD CONSTRAINT entitlements_gift_giver CHECK ((source = 'gift') = (giver IS NOT NULL));
-- What someone gave (the panel's person page, the payer's store refund).
CREATE INDEX entitlements_giver ON entitlements (giver, id) WHERE giver IS NOT NULL;

-- Yönetim › Mağaza "Hediye edilebilir": NULL is the default (yes); false keeps it out of gifts, still sold to oneself.
ALTER TABLE shop_items ADD COLUMN giftable boolean;

-- The chat card of a shop gift (messages.card kind 'shopGift': the item, its days, the note); 257's two kinds stay.
ALTER TABLE messages DROP CONSTRAINT IF EXISTS messages_card_check;
ALTER TABLE messages ADD CONSTRAINT messages_card_check
  CHECK (card IS NULL OR (jsonb_typeof(card) = 'object' AND card->>'kind' IN ('whatsapp', 'iban', 'shopGift')));
