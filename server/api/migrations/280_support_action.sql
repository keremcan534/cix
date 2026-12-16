-- Destek yanıtındaki uygulama içi düğme (owners, 16 Dec 2026): an answer may carry one button that opens a screen of the
-- app, as a key from support-actions.mjs SUPPORT_ACTIONS (never a link). Checked in the code, not here, so a new key
-- needs no migration; a key the app doesn't know shows no button.
ALTER TABLE support_messages ADD COLUMN IF NOT EXISTS action text CHECK (action IS NULL OR action ~ '^[a-z_]{1,40}$');
