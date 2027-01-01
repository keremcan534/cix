-- Undo of 351_ban_rooms_rest.sql: nothing to take back. The rooms it brought back stay (they are their owners' again).
DELETE FROM schema_migrations WHERE name = '351_ban_rooms_rest.sql';
