-- 305_ad_alert_recipient: the panel's Kime column reads 'Bilinmiyor' again for invitations.
ALTER TABLE ad_alerts DROP COLUMN IF EXISTS recipient;
