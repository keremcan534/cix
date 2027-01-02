-- Where a card order was given (owners, 1 Jan 2027: "uygulama içinden kredi kartla satıştan işlem olmuş mu ayırt
-- edebiliyor muyuz"): the app's own "Kredi kartı" tab on Android or on our self-signed iPhone build, or the website.
-- Staff see it in Coins Bank › Siparişler (web-store-admin.mjs); nothing about the price or the crediting reads it.
ALTER TABLE store_orders ADD COLUMN channel text NOT NULL DEFAULT 'web' CHECK (channel IN ('web', 'android', 'iphone'));
-- The orders so far: Google Play's token comes only from the Android app; the iPhone build's own requests name Apple's
-- network library where a browser names itself.
UPDATE store_orders SET channel = 'android' WHERE ext_token IS NOT NULL;
UPDATE store_orders SET channel = 'iphone' WHERE ext_token IS NULL AND user_agent LIKE '%CFNetwork/%' AND user_agent NOT LIKE 'Mozilla/%';
