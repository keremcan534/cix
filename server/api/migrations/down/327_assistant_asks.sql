-- Undo of 327_assistant_asks.sql: the code before it answers on Ben, so the messages only go.
DELETE FROM team_notices WHERE category = 'agency_assistant';
