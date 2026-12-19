-- Dil (owners, 20 Dec 2026; docs/DIL.md): the language a phone's notifications come in, named when the app registers for
-- them. 'tr' for every app that names none.
ALTER TABLE push_tokens ADD COLUMN IF NOT EXISTS lang text NOT NULL DEFAULT 'tr' CHECK (lang IN ('tr', 'en', 'az'));
