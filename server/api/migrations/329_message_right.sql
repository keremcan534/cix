-- Mesaj izni (dm-right.mjs; owners, 24 Dec 2026: "telefon numarası yazabilsin, mesajlaşması ücretsiz olsun"): since when
-- this account writes private messages free and may share a phone number there. Null: an ordinary account. Who gave it
-- and why is in sanction_audit_logs. Given by a Süper yönetici in the panel, never by the account's role.
ALTER TABLE users ADD COLUMN message_right_at timestamptz;
