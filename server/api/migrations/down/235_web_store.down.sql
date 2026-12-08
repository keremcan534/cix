-- Undo of 235_web_store.sql (docs/WEB_MAGAZA.md › Geri alma). Never applied by the API: migrate() reads only the .sql
-- files directly in migrations/. Run by hand, with the API stopped, only BEFORE any real web sale:
--   docker compose exec -T postgres psql -U "$POSTGRES_USER" -v ON_ERROR_STOP=1 < migrations/down/235_web_store.down.sql
-- It refuses (and changes nothing) once a real web purchase was credited: those coins are in the ledger, which is never
-- rewritten. Test (mock, provider sandbox) purchases are play money: they stay as test purchases (platform 'test').
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM purchases WHERE platform = 'web' AND NOT sandbox) THEN
    RAISE EXCEPTION 'Gerçek web satışı var: 235 geri alınamaz (defter kayıtları silinmez)';
  END IF;
  IF EXISTS (SELECT 1 FROM coin_lots WHERE channel = 'web') THEN
    RAISE EXCEPTION 'Web kanalında jeton partisi var: 235 geri alınamaz';
  END IF;
END $$;
UPDATE purchases SET platform = 'test' WHERE platform = 'web' AND sandbox;
DROP TABLE store_mock_payments, store_actions, store_reviews, store_login_codes, store_webhook_events, store_order_events, store_orders, store_settings_log, store_settings, store_packages;
DELETE FROM sessions WHERE scope = 'store';
ALTER TABLE sessions DROP CONSTRAINT sessions_scope_check;
ALTER TABLE sessions ADD CONSTRAINT sessions_scope_check CHECK (scope IN ('full', 'appeal'));
ALTER TABLE coin_lots DROP CONSTRAINT coin_lots_channel_check;
ALTER TABLE coin_lots ADD CONSTRAINT coin_lots_channel_check CHECK (channel IN
  ('google', 'apple', 'test', 'bonus', 'legacy', 'jeton_noktasi', 'toptan', 'bozdurma', 'cevir', 'kampanya', 'odul', 'ugurlu', 'canta'));
ALTER TABLE purchases DROP CONSTRAINT purchases_platform_check;
ALTER TABLE purchases ADD CONSTRAINT purchases_platform_check CHECK (platform IN ('ios', 'android', 'test'));
DELETE FROM schema_migrations WHERE name = '235_web_store.sql';
COMMIT;
