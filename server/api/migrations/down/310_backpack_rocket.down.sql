-- 310_backpack_rocket: Oda roketi puts no gifts in Çantam again (its moves are taken out first; the gifts stay).
DELETE FROM backpack_moves WHERE source = 'rocket';
ALTER TABLE backpack_moves DROP CONSTRAINT IF EXISTS backpack_moves_source_check;
ALTER TABLE backpack_moves ADD CONSTRAINT backpack_moves_source_check CHECK (source IN ('call_task', 'send'));
