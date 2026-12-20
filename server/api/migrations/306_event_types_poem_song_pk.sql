-- Etkinlik Merkezi (owners, 20 Dec 2026): three event types of their own, each starting with its own theme
-- (event-rules.mjs THEMES siir, sarki, pk). A type the team already made with the same id stays as it is.
INSERT INTO event_categories (id, name, icon, theme, sort) VALUES
  ('siir',  'Şiir',  'book',    'siir',  12),
  ('sarki', 'Şarkı', 'mic',     'sarki', 14),
  ('pk',    'PK',    'flash',   'pk',    16)
ON CONFLICT (id) DO NOTHING;
