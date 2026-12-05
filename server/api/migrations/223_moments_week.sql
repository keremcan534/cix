-- Anlar › Önerilen (moments.mjs rankPopular) ranks the last 7 days' posts: they are found by when they were made,
-- not by reading every post ever made (the table only grows: a post taken down keeps its row). Taken down posts are
-- left out, as every feed leaves them out.
CREATE INDEX IF NOT EXISTS moments_by_time ON moments (created_at) WHERE deleted_at IS NULL;
