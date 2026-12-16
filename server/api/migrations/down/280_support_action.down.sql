-- Undoes 280_support_action.sql: the answers lose their buttons, their text stays.
ALTER TABLE support_messages DROP COLUMN IF EXISTS action;
