-- Seviye ayarları › Oda (levels.mjs, system 'room'): the XP each room level starts at, set in the finance panel
-- (owners, 4 Dec 2026). No row: the compiled values (catalog.mjs ROOM_XP_THRESHOLDS), so nothing changes until a save.
ALTER TABLE level_settings DROP CONSTRAINT level_settings_system_check;
ALTER TABLE level_settings ADD CONSTRAINT level_settings_system_check CHECK (system IN ('vip', 'noble', 'wealth', 'charm', 'sub', 'room'));
