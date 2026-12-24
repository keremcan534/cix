-- Undo of 325_apple_tokens.sql. The permissions still waiting to be taken back at Apple are lost with it (the person can
-- remove the app in the iPhone's own settings); sign-in itself doesn't use the table.
DROP TABLE IF EXISTS apple_tokens;
