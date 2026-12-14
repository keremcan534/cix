-- Coins Bank ödeme bilgileri (owners, 14 Dec 2026: "coins banklar kendi numarasını girebilsin, iban girebilsin, iban
-- gönder ödeme bilgileri gitsin"). A Coins Bank keeps its WhatsApp number and up to 5 IBANs (holder, IBAN, bank,
-- note) once, and sends them into a chat with one tap (coins-bank-pay.mjs). Only its owner and admins read them.
CREATE TABLE IF NOT EXISTS coins_bank_pay (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  whatsapp text CHECK (whatsapp IS NULL OR whatsapp ~ '^\+[1-9][0-9]{7,14}$'),
  ibans jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(ibans) = 'array' AND jsonb_array_length(ibans) <= 5),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- A card a message carries (the WhatsApp number or one IBAN): a copy of what was sent at that moment, so a later change
-- of the bank's details never rewrites what a buyer already received. The body holds the same in words for older apps.
ALTER TABLE messages ADD COLUMN IF NOT EXISTS card jsonb
  CHECK (card IS NULL OR (jsonb_typeof(card) = 'object' AND card->>'kind' IN ('whatsapp', 'iban')));
