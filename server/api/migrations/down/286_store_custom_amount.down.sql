-- 283_store_custom_amount: only when no custom-amount order exists (package_id NOT NULL fails otherwise).
ALTER TABLE store_orders DROP CONSTRAINT IF EXISTS store_orders_package_or_custom;
ALTER TABLE store_orders ALTER COLUMN package_id SET NOT NULL;
