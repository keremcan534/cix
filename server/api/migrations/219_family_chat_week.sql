-- Görev Merkezi (family-more.mjs weekProgress: GET /api/family/overview and every chest opening) counts the family's
-- chat lines since the week began. With only family_messages_of (family_id, id DESC) it walked every line the family
-- ever wrote (the chat is never pruned): about a second for a busy family a year in (2M rows, perf audit Dec 2026);
-- with this index it reads the week's lines only (10–20 ms).
CREATE INDEX IF NOT EXISTS family_messages_family_time ON family_messages (family_id, created_at);
