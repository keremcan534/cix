-- Undo of 260_shop_gifts.sql: gifts given stay as rows; their source can't be kept under 253's list, so this only
-- runs on a database without any.
ALTER TABLE shop_items DROP COLUMN IF EXISTS giftable;
DROP INDEX IF EXISTS entitlements_giver;
ALTER TABLE entitlements DROP CONSTRAINT IF EXISTS entitlements_gift_giver;
ALTER TABLE entitlements DROP COLUMN IF EXISTS note;
ALTER TABLE entitlements DROP COLUMN IF EXISTS giver;
ALTER TABLE entitlements DROP CONSTRAINT IF EXISTS entitlements_source_check;
ALTER TABLE entitlements ADD CONSTRAINT entitlements_source_check
  CHECK (source IN ('buy', 'bridge', 'migrate', 'admin', 'event', 'task', 'level', 'rocket', 'role'));
ALTER TABLE messages DROP CONSTRAINT IF EXISTS messages_card_check;
ALTER TABLE messages ADD CONSTRAINT messages_card_check
  CHECK (card IS NULL OR (jsonb_typeof(card) = 'object' AND card->>'kind' IN ('whatsapp', 'iban'))) NOT VALID;
