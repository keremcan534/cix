-- 306_event_types_poem_song_pk: a type an event already uses stays, switched off.
DELETE FROM event_categories c WHERE c.id IN ('siir', 'sarki', 'pk') AND NOT EXISTS (SELECT 1 FROM events e WHERE e.category = c.id);
UPDATE event_categories SET active = false, theme = 'sade' WHERE id IN ('siir', 'sarki', 'pk');
UPDATE events SET theme = 'sade' WHERE theme IN ('siir', 'sarki', 'pk');
