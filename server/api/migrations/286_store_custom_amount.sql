-- Web mağazası: "Daha fazla satın al" (17 Dec 2026). A custom-amount order has no store_packages row: its package_id
-- is NULL and its package_code 'custom' (web-store-rules.mjs CUSTOM_CODE); every package order keeps its package.
ALTER TABLE store_orders ALTER COLUMN package_id DROP NOT NULL;
ALTER TABLE store_orders ADD CONSTRAINT store_orders_package_or_custom CHECK (package_id IS NOT NULL OR package_code = 'custom');
