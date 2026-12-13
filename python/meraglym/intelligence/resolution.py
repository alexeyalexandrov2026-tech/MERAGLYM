import json

from meraglym.intelligence.normalize import (
    normalize_relationship_type,
    normalize_type,
    normalize_value,
)

# Used when an adapter does not say how sure it is: "unknown", not "certain".
DEFAULT_CONFIDENCE = 0.5
DEFAULT_RELIABILITY = 0.5


class EntityResolutionEngine:
    """
    Deterministic and Fuzzy matching engine inspired by OpenCTI and enterprise resolution layers.
    Ensures that before a new entity is inserted by an adapter, it is deduplicated against existing records.

    With ``autocommit=True`` (the default) every write is committed at once. The
    worker passes ``autocommit=False`` and commits a job's entities and
    observations together with the job's COMPLETED status, so a job that fails
    part-way leaves nothing behind.
    """

    def __init__(self, db_conn, autocommit: bool = True):
        self.conn = db_conn
        self.autocommit = autocommit

    def _commit(self):
        if self.autocommit:
            self.conn.commit()

    def resolve_entity(self, entity_type: str, value: str, aliases: list | None = None) -> tuple[int | None, bool]:
        """
        Attempts to resolve an entity by its type and value.
        If it finds a match, returns (entity_id, True).
        If no match is found, returns (None, False).
        """
        # Ambiguous types that should NEVER merge solely on a non-unique 'value' (e.g. human names)
        # without stronger correlation metadata (which is handled later in CorrelationEngine).
        ambiguous_types = {"Person"}
        if entity_type in ambiguous_types:
            return None, False

        # Step 1: Exact deterministic match (type + value)
        with self.conn.cursor() as cur:
            cur.execute('''
                SELECT id, aliases
                FROM "Entity"
                WHERE type = %s AND value = %s
            ''', (entity_type, value))
            row = cur.fetchone()

            if row:
                entity_id, existing_aliases = row

                # Step 1b: Merge aliases if new ones are provided
                if aliases:
                    existing_aliases_list = existing_aliases if existing_aliases else []
                    merged = list(set(existing_aliases_list + aliases))
                    if len(merged) > len(existing_aliases_list):
                        cur.execute('''
                            UPDATE "Entity"
                            SET aliases = %s, "updatedAt" = NOW()
                            WHERE id = %s
                        ''', (json.dumps(merged), entity_id))
                        self._commit()

                return entity_id, True

            # Step 2: Alias-based fuzzy match (if exact value didn't match but an alias does)
            if aliases:
                for alias in aliases:
                    cur.execute('''
                        SELECT id, aliases
                        FROM "Entity"
                        WHERE type = %s
                          AND aliases @> %s::jsonb
                        LIMIT 1
                    ''', (entity_type, json.dumps([alias])))

                    alias_row = cur.fetchone()
                    if alias_row:
                        entity_id, existing_aliases = alias_row
                        existing_aliases_list = existing_aliases if existing_aliases else []
                        merged = list(set(existing_aliases_list + aliases))
                        if len(merged) > len(existing_aliases_list):
                            cur.execute('''
                                UPDATE "Entity"
                                SET aliases = %s, "updatedAt" = NOW()
                                WHERE id = %s
                            ''', (json.dumps(merged), entity_id))
                            self._commit()
                        return entity_id, True

        return None, False

    def insert_or_resolve(
        self,
        entity_type: str,
        value: str,
        metadata: dict | None = None,
        confidence: float | None = None,
        reliability: float | None = None,
        aliases: list | None = None,
    ) -> int:
        """
        Main entry point for adapters. Resolves the entity, and if missing, inserts it.
        Returns the canonical Entity ID.

        The insert is an upsert on the (type, value) unique key, so a row that
        appeared since the lookup (another worker, an earlier observation in the
        same job, or an ambiguous type that skipped the lookup) returns its id
        instead of failing the job. Adapters that emit ambiguous types such as
        "Person" must therefore put a record-unique part in ``value`` (e.g. the
        source card URL): two people with the same name then stay two entities,
        while the same source record maps to the same entity every time.

        An entity's confidence and reliability are the highest any observation
        has reported; each observation's own values are kept in "Observation".
        A missing value counts as DEFAULT_CONFIDENCE / DEFAULT_RELIABILITY.

        ``value`` is normalised first (see normalize.py). New metadata is
        merged into the stored metadata, its keys replacing the old ones.
        """
        entity_type = normalize_type(entity_type)
        value = normalize_value(entity_type, value)
        meta_json = json.dumps(metadata, default=str) if metadata else None
        confidence = DEFAULT_CONFIDENCE if confidence is None else confidence
        reliability = DEFAULT_RELIABILITY if reliability is None else reliability
        entity_id, resolved = self.resolve_entity(entity_type, value, aliases)
        if resolved and entity_id:
            with self.conn.cursor() as cur:
                cur.execute('''
                    UPDATE "Entity"
                    SET confidence = GREATEST(confidence, %(c)s),
                        reliability = GREATEST(reliability, %(r)s),
                        metadata = CASE
                            WHEN %(m)s::jsonb IS NULL THEN metadata
                            WHEN jsonb_typeof(metadata) = 'object' AND jsonb_typeof(%(m)s::jsonb) = 'object'
                                THEN metadata || %(m)s::jsonb
                            ELSE %(m)s::jsonb
                        END,
                        "updatedAt" = NOW()
                    WHERE id = %(id)s AND (confidence < %(c)s OR reliability < %(r)s OR %(m)s::jsonb IS NOT NULL)
                ''', {"c": confidence, "r": reliability, "m": meta_json, "id": entity_id})
            self._commit()
            return entity_id

        # Not found, insert new canonical entity
        with self.conn.cursor() as cur:
            cur.execute('''
                INSERT INTO "Entity" (type, value, metadata, confidence, reliability, aliases, "createdAt", "updatedAt")
                VALUES (%s, %s, %s, %s, %s, %s, NOW(), NOW())
                ON CONFLICT (type, value) DO UPDATE SET
                    confidence = GREATEST("Entity".confidence, EXCLUDED.confidence),
                    reliability = GREATEST("Entity".reliability, EXCLUDED.reliability),
                    metadata = CASE
                        WHEN EXCLUDED.metadata IS NULL THEN "Entity".metadata
                        WHEN jsonb_typeof("Entity".metadata) = 'object' AND jsonb_typeof(EXCLUDED.metadata) = 'object'
                            THEN "Entity".metadata || EXCLUDED.metadata
                        ELSE EXCLUDED.metadata
                    END,
                    "updatedAt" = NOW()
                RETURNING id
            ''', (
                entity_type,
                value,
                meta_json,
                confidence,
                reliability,
                json.dumps(aliases) if aliases else None
            ))
            new_id = cur.fetchone()[0]
        self._commit()
        return new_id

    def ensure_source(self, name: str, region: str = "GLOBAL") -> int:
        """Return the id of the "Source" row named ``name`` (an adapter identifier), creating it if needed.

        ``region`` must be a value of the Prisma ``Region`` enum (GLOBAL, CIS, ...).
        """
        with self.conn.cursor() as cur:
            cur.execute('''
                INSERT INTO "Source" (name, region, "createdAt", "updatedAt")
                VALUES (%s, %s::"Region", NOW(), NOW())
                ON CONFLICT (name) DO UPDATE SET "updatedAt" = NOW()
                RETURNING id
            ''', (name, region))
            source_id = cur.fetchone()[0]
        self._commit()
        return source_id

    def record_observation(self, entity_id: int, source_id: int | None, payload: dict) -> int:
        """Store one sighting of an entity: which source saw it, when, and what it reported.

        ``payload["job_id"]``, when present, is also stored in "jobId", which
        decides whose results the observation belongs to.
        """
        job_id = payload.get("job_id")
        with self.conn.cursor() as cur:
            cur.execute('''
                INSERT INTO "Observation" ("entityId", "sourceId", "jobId", timestamp, payload, "createdAt")
                VALUES (%s, %s, %s, NOW(), %s, NOW())
                RETURNING id
            ''', (entity_id, source_id, job_id if isinstance(job_id, int) else None, json.dumps(payload, default=str)))
            observation_id = cur.fetchone()[0]
        self._commit()
        return observation_id

    def link(
        self,
        source_entity_id: int,
        target_entity_id: int,
        rel_type: str,
        confidence: float | None = None,
        source_id: int | None = None,
        job_id: int | None = None,
    ) -> int | None:
        """Record that one entity relates to another, e.g. Person DIRECTOR_OF Company.

        Upserts on (source, target, type): the stored confidence is the highest
        reported, and the source and job are those of the latest report.
        Returns the relationship id, or None for a self-link or an empty type.
        """
        rel_type = normalize_relationship_type(rel_type)
        if not rel_type or source_entity_id == target_entity_id:
            return None
        confidence = DEFAULT_CONFIDENCE if confidence is None else confidence
        with self.conn.cursor() as cur:
            cur.execute('''
                INSERT INTO "Relationship"
                    ("sourceEntityId", "targetEntityId", type, confidence, "sourceId", "jobId", "createdAt", "updatedAt")
                VALUES (%s, %s, %s, %s, %s, %s, NOW(), NOW())
                ON CONFLICT ("sourceEntityId", "targetEntityId", type) DO UPDATE SET
                    confidence = GREATEST("Relationship".confidence, EXCLUDED.confidence),
                    "sourceId" = COALESCE(EXCLUDED."sourceId", "Relationship"."sourceId"),
                    "jobId" = COALESCE(EXCLUDED."jobId", "Relationship"."jobId"),
                    "updatedAt" = NOW()
                RETURNING id
            ''', (source_entity_id, target_entity_id, rel_type, confidence, source_id, job_id))
            rel_id = cur.fetchone()[0]
        self._commit()
        return rel_id
