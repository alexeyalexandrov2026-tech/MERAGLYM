-- Data only: merge catalog rows that ingest runs before PR #27 duplicated.
--
-- Those runs inserted every sibling of a folder that had no match, so an entry
-- listed twice (same parent, name and url) became two rows, and the children
-- of such a folder went under one copy only. Keep the oldest row of each
-- (parentId, name, url) group, move the other rows' children under it, then
-- delete the other rows. A row is deleted only once it has no children, so the
-- ON DELETE CASCADE on "parentId" never removes anything; moved children can
-- in turn duplicate the keeper's, which the next pass merges.
DO $$
DECLARE
  moved integer;
  deleted integer;
BEGIN
  LOOP
    UPDATE "Node" AS c
    SET "parentId" = d.keep
    FROM (
      SELECT id, min(id) OVER (PARTITION BY "parentId", name, url) AS keep
      FROM "Node"
    ) AS d
    WHERE c."parentId" = d.id AND d.id <> d.keep;
    GET DIAGNOSTICS moved = ROW_COUNT;

    DELETE FROM "Node" AS n
    USING (
      SELECT id, min(id) OVER (PARTITION BY "parentId", name, url) AS keep
      FROM "Node"
    ) AS d
    WHERE n.id = d.id
      AND d.id <> d.keep
      AND NOT EXISTS (SELECT 1 FROM "Node" AS child WHERE child."parentId" = n.id);
    GET DIAGNOSTICS deleted = ROW_COUNT;

    EXIT WHEN moved = 0 AND deleted = 0;
  END LOOP;
END $$;
