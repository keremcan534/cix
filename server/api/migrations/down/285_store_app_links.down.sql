DROP INDEX IF EXISTS store_orders_ext_due;
ALTER TABLE store_orders DROP COLUMN IF EXISTS ext_token, DROP COLUMN IF EXISTS ext_reported_at, DROP COLUMN IF EXISTS ext_refund_reported_at, DROP COLUMN IF EXISTS ext_tries, DROP COLUMN IF EXISTS ext_error;
DROP TABLE IF EXISTS store_app_links;
