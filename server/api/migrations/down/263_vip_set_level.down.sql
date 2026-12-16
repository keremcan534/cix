-- 263_vip_set_level: VIP set items are no longer put on by themselves.
ALTER TABLE users DROP COLUMN IF EXISTS vip_set_level;
