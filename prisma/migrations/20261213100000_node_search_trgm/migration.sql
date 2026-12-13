-- Trigram indexes so case-insensitive substring search (ILIKE '%term%') on the
-- catalogue stays fast as it grows from ~1.4k to tens of thousands of nodes.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS "Node_name_trgm_idx" ON "Node" USING gin ("name" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "Node_description_trgm_idx" ON "Node" USING gin ("description" gin_trgm_ops);
