"""Worker and entity-resolution tests against a real PostgreSQL.

Set TEST_DATABASE_URL to a disposable database to run them (CI starts a
postgres service for this). Each test works in its own temporary schema, whose
"Job" and "Entity" tables mirror prisma/schema.prisma, including the
(type, value) unique key that the mocked-cursor tests cannot exercise.
"""
import os
import time
import uuid
from datetime import UTC, datetime, timedelta

import psycopg
import pytest
from psycopg.types.json import Jsonb

from meraglym.etl import worker
from meraglym.intelligence.resolution import EntityResolutionEngine
from meraglym.osint.cis import mvd

TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not TEST_DATABASE_URL, reason="TEST_DATABASE_URL is not set")

DDL = '''
CREATE TABLE "Node" (
    id SERIAL PRIMARY KEY,
    "parentId" INTEGER REFERENCES "Node"(id) ON DELETE CASCADE ON UPDATE CASCADE,
    name TEXT NOT NULL,
    type TEXT NOT NULL,
    url TEXT,
    description TEXT,
    status TEXT,
    pricing TEXT,
    "bestFor" TEXT,
    input TEXT,
    output TEXT,
    opsec TEXT,
    "opsecNote" TEXT,
    "localInstall" BOOLEAN,
    "googleDork" BOOLEAN,
    registration BOOLEAN,
    "editUrl" BOOLEAN,
    api BOOLEAN,
    "invitationOnly" BOOLEAN,
    deprecated BOOLEAN,
    instruction TEXT,
    command TEXT,
    platform TEXT,
    stars INTEGER,
    "lastActivity" TEXT,
    archived BOOLEAN,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "Node_parentId_idx" ON "Node"("parentId");
CREATE TABLE "Job" (
    id SERIAL PRIMARY KEY,
    type TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING',
    payload JSONB,
    result JSONB,
    error TEXT,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "retryCount" INTEGER NOT NULL DEFAULT 0,
    "maxRetries" INTEGER NOT NULL DEFAULT 3,
    "createdById" TEXT,
    "caseId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE TABLE "AuditLog" (
    id SERIAL PRIMARY KEY,
    at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorId" TEXT,
    "actorEmail" TEXT,
    action TEXT NOT NULL,
    "targetType" TEXT,
    "targetId" TEXT,
    "caseId" INTEGER,
    ip TEXT,
    details JSONB
);
CREATE INDEX "AuditLog_at_idx" ON "AuditLog"(at);
CREATE TABLE "Entity" (
    id SERIAL PRIMARY KEY,
    type TEXT NOT NULL,
    value TEXT NOT NULL,
    metadata JSONB,
    confidence DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    reliability DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    aliases JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "Entity_type_value_key" ON "Entity"(type, value);
CREATE INDEX "Entity_aliases_idx" ON "Entity" USING GIN (aliases jsonb_path_ops);
CREATE TYPE "Region" AS ENUM ('GLOBAL', 'NORTH_AMERICA', 'EUROPE', 'CIS', 'ASIA', 'LATIN_AMERICA', 'MIDDLE_EAST', 'AFRICA');
CREATE TABLE "Source" (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    region "Region" NOT NULL DEFAULT 'GLOBAL',
    description TEXT,
    url TEXT,
    "lastSuccess" TIMESTAMP(3),
    "errorRate" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "Source_name_key" ON "Source"(name);
CREATE TABLE "Observation" (
    id SERIAL PRIMARY KEY,
    "entityId" INTEGER NOT NULL REFERENCES "Entity"(id) ON DELETE CASCADE,
    "sourceId" INTEGER REFERENCES "Source"(id) ON DELETE SET NULL,
    "jobId" INTEGER REFERENCES "Job"(id) ON DELETE SET NULL,
    timestamp TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    payload JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "Observation_entityId_idx" ON "Observation"("entityId");
CREATE INDEX "Observation_sourceId_idx" ON "Observation"("sourceId");
CREATE TABLE "Relationship" (
    id SERIAL PRIMARY KEY,
    "sourceEntityId" INTEGER NOT NULL REFERENCES "Entity"(id) ON DELETE CASCADE,
    "targetEntityId" INTEGER NOT NULL REFERENCES "Entity"(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    confidence DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sourceId" INTEGER REFERENCES "Source"(id) ON DELETE SET NULL,
    "jobId" INTEGER REFERENCES "Job"(id) ON DELETE SET NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "Relationship_sourceEntityId_targetEntityId_type_key" ON "Relationship"("sourceEntityId", "targetEntityId", type);
'''

WANTED_HTML = """
<div class="bs-item"><a href="/wanted/person/1">ИВАНОВ ИВАН ИВАНОВИЧ</a></div>
<div class="bs-item"><a href="/wanted/person/1">ИВАНОВ ИВАН ИВАНОВИЧ</a></div>
<div class="bs-item"><a href="/wanted/person/2">ИВАНОВ ИВАН ИВАНОВИЧ</a></div>
"""


@pytest.fixture
def db():
    schema = f"t_{uuid.uuid4().hex[:12]}"
    admin = psycopg.connect(TEST_DATABASE_URL, autocommit=True)
    admin.execute(f'CREATE SCHEMA "{schema}"')

    def connect_fn():
        return psycopg.connect(TEST_DATABASE_URL, options=f"-csearch_path={schema} -ctimezone=GMT")  # GMT is built into postgres; "UTC" needs tz data

    conn = connect_fn()
    conn.execute(DDL)
    conn.commit()
    try:
        yield conn, connect_fn
    finally:
        conn.close()
        admin.execute(f'DROP SCHEMA "{schema}" CASCADE')
        admin.close()


def _utc(minutes_ago: float = 0) -> datetime:
    return datetime.now(UTC) - timedelta(minutes=minutes_ago)


def _insert_job(conn, *, status="PENDING", payload=None, retry_count=0, max_retries=3, updated_minutes_ago=0.0) -> int:
    with conn.cursor() as cur:
        cur.execute(
            'INSERT INTO "Job" (type, status, payload, "retryCount", "maxRetries", "updatedAt") '
            "VALUES ('run_adapter', %s, %s, %s, %s, %s) RETURNING id",
            (status, Jsonb(payload or {}), retry_count, max_retries, _utc(updated_minutes_ago)),
        )
        job_id = cur.fetchone()[0]
    conn.commit()
    return job_id


def _job(conn, job_id):
    with conn.cursor() as cur:
        cur.execute('SELECT status, "retryCount", error, result, "updatedAt" FROM "Job" WHERE id = %s', (job_id,))
        row = cur.fetchone()
    conn.commit()
    return row


class _FakeWantedSite:
    def __init__(self):
        self.text = WANTED_HTML

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    async def get(self, url, params=None):
        return self

    def raise_for_status(self):
        return None


# --- H2: Person entities and the (type, value) unique key ---------------------------------

def test_upsert_returns_the_same_id_for_the_same_person_record(db):
    conn, _ = db
    engine = EntityResolutionEngine(conn)
    first = engine.insert_or_resolve("Person", "ИВАНОВ ИВАН (/wanted/person/1)")
    again = engine.insert_or_resolve("Person", "ИВАНОВ ИВАН (/wanted/person/1)")
    other = engine.insert_or_resolve("Person", "ИВАНОВ ИВАН (/wanted/person/2)")
    assert first == again
    assert other != first


def test_repeated_mvd_lookup_completes_and_keeps_namesakes_apart(db, monkeypatch):
    conn, _ = db
    monkeypatch.setattr(mvd, "ru_http_client", lambda **kwargs: _FakeWantedSite())
    payload = {"adapter_identifier": "mvd_wanted", "value": "Иванов Иван"}

    results = []
    for _ in range(2):  # the second lookup used to fail on the unique key
        job_id = _insert_job(conn, payload=payload)
        assert worker.claim_and_process(conn) is True
        status, _retry_count, error, result, _updated = _job(conn, job_id)
        assert (status, error) == ("COMPLETED", None)
        results.append(result)

    ids_first = [o["resolved_entity_id"] for o in results[0]["observations"]]
    ids_second = [o["resolved_entity_id"] for o in results[1]["observations"]]
    assert len(ids_first) == 2 and len(set(ids_first)) == 2  # two cards, same name
    assert ids_first == ids_second
    with conn.cursor() as cur:
        cur.execute('SELECT count(*) FROM "Entity" WHERE type = %s', ("Person",))
        assert cur.fetchone()[0] == 2
    conn.commit()


# --- H3: lost RUNNING jobs ------------------------------------------------------------------

def test_reaper_requeues_lost_jobs_and_fails_exhausted_ones(db):
    conn, _ = db
    lost = _insert_job(conn, status="RUNNING", updated_minutes_ago=10)
    exhausted = _insert_job(conn, status="RUNNING", retry_count=3, max_retries=3, updated_minutes_ago=10)
    live = _insert_job(conn, status="RUNNING", updated_minutes_ago=0)
    pending = _insert_job(conn, status="PENDING", updated_minutes_ago=10)

    assert worker.reap_stale_jobs(conn, stale_after=300) == 2

    status, retry_count, error, _, _ = _job(conn, lost)
    assert (status, retry_count) == ("RETRY", 1)
    assert error.startswith("WORKER_LOST")
    status, retry_count, error, _, _ = _job(conn, exhausted)
    assert (status, retry_count) == ("FAILED", 4)
    assert error.startswith("WORKER_LOST")
    assert _job(conn, live)[0] == "RUNNING"
    assert _job(conn, pending)[0] == "PENDING"


def test_heartbeat_keeps_a_live_job_from_being_reaped(db):
    conn, connect_fn = db
    job_id = _insert_job(conn, status="RUNNING", updated_minutes_ago=10)
    with worker._Heartbeat(job_id, connect_fn, interval=0.1):
        time.sleep(0.6)
    assert worker.reap_stale_jobs(conn, stale_after=60) == 0
    assert _job(conn, job_id)[0] == "RUNNING"


def test_heartbeat_does_not_touch_a_finished_job(db):
    conn, connect_fn = db
    job_id = _insert_job(conn, status="COMPLETED", updated_minutes_ago=10)
    before = _job(conn, job_id)[4]
    with worker._Heartbeat(job_id, connect_fn, interval=0.1):
        time.sleep(0.4)
    assert _job(conn, job_id)[4] == before


def test_process_job_heartbeats_while_the_adapter_runs(db, monkeypatch):
    conn, connect_fn = db
    observed = {}

    class SlowAdapter:
        async def execute(self, payload):
            import asyncio

            with connect_fn() as probe:
                observed["before"] = probe.execute('SELECT "updatedAt" FROM "Job" WHERE id = %s', (job_id,)).fetchone()[0]
            await asyncio.sleep(0.8)
            with connect_fn() as probe:
                observed["after"] = probe.execute('SELECT "updatedAt" FROM "Job" WHERE id = %s', (job_id,)).fetchone()[0]
            return []

    from meraglym.osint.registry import registry

    monkeypatch.setattr(worker, "HEARTBEAT_INTERVAL", 0.1)
    monkeypatch.setattr(registry, "get_adapter", lambda identifier: SlowAdapter())
    job_id = _insert_job(conn, payload={"adapter_identifier": "slow"})

    assert worker.claim_and_process(conn, heartbeat_connect=connect_fn) is True
    assert _job(conn, job_id)[0] == "COMPLETED"
    assert observed["after"] > observed["before"]


def test_heartbeat_of_a_reaped_attempt_does_not_refresh_the_next_one(db):
    conn, connect_fn = db
    # Attempt 1 (retryCount 0) was reaped; attempt 2 (retryCount 1) now runs on another worker.
    job_id = _insert_job(conn, status="RUNNING", retry_count=1, updated_minutes_ago=10)
    before = _job(conn, job_id)[4]
    with worker._Heartbeat(job_id, connect_fn, interval=0.1, retry_count=0):
        time.sleep(0.4)
    assert _job(conn, job_id)[4] == before


def _reaped_while_running(conn, connect_fn, monkeypatch, outcome):
    """Run a job whose adapter, mid-run, sees the reaper requeue the job (as if the heartbeat had stopped)."""
    from meraglym.osint.registry import registry

    class ReapedAdapter:
        region = "GLOBAL"

        async def execute(self, payload):
            with connect_fn() as other:
                assert worker.reap_stale_jobs(other, stale_after=0) == 1
            if outcome == "fail":
                raise RuntimeError("tool crashed after the job was requeued")
            return [{"entity_type": "Email", "entity_value": "late@example.com"}]

    monkeypatch.setattr(registry, "get_adapter", lambda identifier: ReapedAdapter())
    job_id = _insert_job(conn, payload={"adapter_identifier": "reaped"}, updated_minutes_ago=10)
    assert worker.claim_and_process(conn) is True
    return job_id


def test_result_of_a_reaped_attempt_is_discarded(db, monkeypatch):
    conn, connect_fn = db
    job_id = _reaped_while_running(conn, connect_fn, monkeypatch, "complete")
    status, retry_count, error, result, _ = _job(conn, job_id)
    # The reaper's verdict stands: the job is queued for another attempt, not COMPLETED.
    assert (status, retry_count, result) == ("RETRY", 1, None)
    assert error.startswith("WORKER_LOST")
    for table in ("Entity", "Observation", "Source"):
        assert _rows(conn, f'SELECT count(*) FROM "{table}"') == [(0,)], table


def test_error_of_a_reaped_attempt_does_not_count_twice(db, monkeypatch):
    conn, connect_fn = db
    job_id = _reaped_while_running(conn, connect_fn, monkeypatch, "fail")
    status, retry_count, error, _, _ = _job(conn, job_id)
    assert (status, retry_count) == ("RETRY", 1)
    assert error.startswith("WORKER_LOST")


def test_error_does_not_reopen_a_job_closed_while_it_ran(db, monkeypatch):
    """A job set to a final status mid-run (retryCount untouched) stays there when the attempt then fails."""
    from meraglym.osint.registry import registry

    conn, connect_fn = db

    class ClosedAdapter:
        region = "GLOBAL"

        async def execute(self, payload):
            with connect_fn() as other, other.cursor() as cur:
                cur.execute('UPDATE "Job" SET status = %s, error = %s', ("FAILED", "closed by admin"))
            raise RuntimeError("tool crashed after the job was closed")

    monkeypatch.setattr(registry, "get_adapter", lambda identifier: ClosedAdapter())
    job_id = _insert_job(conn, payload={"adapter_identifier": "closed"})
    assert worker.claim_and_process(conn) is True
    status, retry_count, error, _, _ = _job(conn, job_id)
    assert (status, retry_count, error) == ("FAILED", 0, "closed by admin")


# --- Provenance, atomic writes and result counts ---------------------------------------------

class _ListAdapter:
    region = "RU"

    def __init__(self, observations):
        self.observations = observations

    async def execute(self, payload):
        return [dict(o) for o in self.observations]


def _run_fake_adapter(conn, monkeypatch, observations, identifier="fake_ru"):
    from meraglym.osint.registry import registry

    monkeypatch.setattr(registry, "get_adapter", lambda ident: _ListAdapter(observations))
    job_id = _insert_job(conn, payload={"adapter_identifier": identifier})
    assert worker.claim_and_process(conn) is True
    return job_id


def _rows(conn, sql, params=()):
    with conn.cursor() as cur:
        cur.execute(sql, params)
        rows = cur.fetchall()
    conn.commit()
    return rows


def test_completed_job_records_its_source_and_each_observation(db, monkeypatch):
    conn, _ = db
    job_id = _run_fake_adapter(conn, monkeypatch, [
        {"entity_type": "Email", "entity_value": "a@example.com", "confidence": 0.9, "metadata": {"source": "t"}},
        {"entity_type": "Email", "entity_value": "a@example.com", "confidence": 0.6},
    ])
    assert _job(conn, job_id)[0] == "COMPLETED"

    assert _rows(conn, 'SELECT name, region::text FROM "Source"') == [("fake_ru", "CIS")]
    observations = _rows(conn, 'SELECT o.payload, s.name FROM "Observation" o JOIN "Source" s ON s.id = o."sourceId"')
    assert len(observations) == 2
    assert all(payload["job_id"] == job_id and payload["adapter"] == "fake_ru" and name == "fake_ru"
               for payload, name in observations)
    assert sorted(payload["confidence"] for payload, _ in observations) == [0.6, 0.9]
    # The entity keeps the highest confidence reported; reliability was never given, so it is "unknown" (0.5).
    assert _rows(conn, 'SELECT confidence, reliability FROM "Entity"') == [(0.9, 0.5)]


def test_failed_job_leaves_no_partial_entities(db, monkeypatch):
    conn, _ = db
    job_id = _run_fake_adapter(conn, monkeypatch, [
        {"entity_type": "Email", "entity_value": "ok@example.com"},
        {"entity_type": None, "entity_value": "breaks the NOT NULL type column"},
    ])
    status, retry_count, error, _, _ = _job(conn, job_id)
    assert (status, retry_count) == ("RETRY", 1)
    assert "Traceback" in error
    for table in ("Entity", "Observation", "Source"):
        assert _rows(conn, f'SELECT count(*) FROM "{table}"') == [(0,)], table


def test_result_reports_total_truncation_and_dropped_rows(db, monkeypatch):
    conn, _ = db
    monkeypatch.setattr(worker, "MAX_OBSERVATIONS", 3)
    job_id = _run_fake_adapter(conn, monkeypatch, [
        {"entity_type": "Email", "entity_value": "a@example.com"},
        {"entity_type": "Email", "entity_value": ""},
        {"entity_type": "Email", "entity_value": "b@example.com"},
        {"entity_type": "Email", "entity_value": "c@example.com"},
    ])
    result = _job(conn, job_id)[3]
    assert (result["count"], result["total"], result["truncated"], result["dropped"]) == (2, 4, True, 1)
    assert [o["entity_value"] for o in result["observations"]] == ["a@example.com", "b@example.com"]


def test_arf_ingest_keeps_the_tree_and_is_idempotent(db, monkeypatch, tmp_path):
    """Every new folder at a level keeps its children (one RETURNING result set per row)."""
    import json
    from contextlib import contextmanager

    from meraglym.etl import ingest_arf

    conn, connect_fn = db

    @contextmanager
    def connection():
        c = connect_fn()
        try:
            yield c
        finally:
            c.close()

    monkeypatch.setattr(ingest_arf, "get_db_connection", connection)
    tree = {
        "name": "Root",
        "children": [
            {"name": f"Folder {i}", "children": [{"name": f"Tool {i}.{j}", "url": "https://example.com"} for j in range(3)]}
            for i in range(4)
        ],
    }
    source = tmp_path / "arf.json"
    source.write_text(json.dumps(tree), encoding="utf-8")

    for _ in range(2):
        ingest_arf.run_etl(str(source))
        rows = _rows(conn, 'SELECT name, "parentId" FROM "Node"')
        assert len(rows) == 1 + 4 + 12
        assert [r for r in rows if r[1] is None] == [("Root", None)]
        by_parent = _rows(
            conn,
            'SELECT p.name, count(*) FROM "Node" c JOIN "Node" p ON p.id = c."parentId" GROUP BY p.name ORDER BY p.name',
        )
        assert by_parent == [(f"Folder {i}", 3) for i in range(4)] + [("Root", 4)]


def test_arf_ingest_keeps_same_named_siblings_apart(db, monkeypatch, tmp_path):
    """Two sites with one name in a folder ("SunCalc" .net and .org) stay two rows on every run;
    an exact duplicate stays one row, and a unique name still follows a changed URL."""
    import json
    from contextlib import contextmanager

    from meraglym.etl import ingest_arf

    conn, connect_fn = db

    @contextmanager
    def connection():
        c = connect_fn()
        try:
            yield c
        finally:
            c.close()

    monkeypatch.setattr(ingest_arf, "get_db_connection", connection)

    def tree(maps_url):
        return {"name": "Root", "children": [
            {"name": "SunCalc", "url": "https://suncalc.net/"},
            {"name": "SunCalc", "url": "https://suncalc.org/"},
            {"name": "OSM", "url": "https://www.openstreetmap.org/"},
            {"name": "OSM", "url": "https://www.openstreetmap.org/"},
            {"name": "Maps", "url": maps_url},
        ]}

    source = tmp_path / "arf.json"
    for maps_url in ("https://maps.example/", "https://maps.example/", "https://maps.example/new"):
        source.write_text(json.dumps(tree(maps_url)), encoding="utf-8")
        ingest_arf.run_etl(str(source))
        rows = _rows(conn, 'SELECT name, url FROM "Node" WHERE "parentId" IS NOT NULL ORDER BY name, url')
        assert rows == [
            ("Maps", maps_url),
            ("OSM", "https://www.openstreetmap.org/"),
            ("SunCalc", "https://suncalc.net/"),
            ("SunCalc", "https://suncalc.org/"),
        ]


def test_arf_ingest_unique_name_keeps_to_its_own_url_row(db, monkeypatch, tmp_path):
    """Once a same-named sibling is gone from arf.json, the one left updates its own row, not the other."""
    import json
    from contextlib import contextmanager

    from meraglym.etl import ingest_arf

    conn, connect_fn = db

    @contextmanager
    def connection():
        c = connect_fn()
        try:
            yield c
        finally:
            c.close()

    monkeypatch.setattr(ingest_arf, "get_db_connection", connection)
    source = tmp_path / "arf.json"

    def run(*urls):
        children = [{"name": "SunCalc", "url": url, "description": f"run {len(urls)}"} for url in urls]
        source.write_text(json.dumps({"name": "Root", "children": children}), encoding="utf-8")
        ingest_arf.run_etl(str(source))
        return _rows(conn, 'SELECT url, description FROM "Node" WHERE name = %s ORDER BY id', ("SunCalc",))

    assert run("https://suncalc.net/", "https://suncalc.org/") == [
        ("https://suncalc.net/", "run 2"), ("https://suncalc.org/", "run 2")]
    # Only .org is left: it updates the .org row, and the .net row stays as it was.
    for _ in range(2):
        assert run("https://suncalc.org/") == [
            ("https://suncalc.net/", "run 2"), ("https://suncalc.org/", "run 1")]


DAY = 24 * 60  # minutes


def _insert_entity(conn, value, *, updated_minutes_ago=0.0) -> int:
    with conn.cursor() as cur:
        cur.execute(
            'INSERT INTO "Entity" (type, value, "updatedAt") VALUES (%s, %s, %s) RETURNING id',
            ("Email", value, _utc(updated_minutes_ago)),
        )
        entity_id = cur.fetchone()[0]
    conn.commit()
    return entity_id


def _insert_observation(conn, entity_id, *, created_minutes_ago=0.0) -> None:
    with conn.cursor() as cur:
        cur.execute(
            'INSERT INTO "Observation" ("entityId", payload, "createdAt") VALUES (%s, %s, %s)',
            (entity_id, Jsonb({"job_id": 1}), _utc(created_minutes_ago)),
        )
    conn.commit()


def test_purge_clears_old_finished_jobs_only(db):
    conn, _ = db
    old_done = _insert_job(conn, status="COMPLETED", payload={"value": "old@example.org"}, updated_minutes_ago=200 * DAY)
    old_running = _insert_job(conn, status="RUNNING", payload={"value": "run@example.org"}, updated_minutes_ago=200 * DAY)
    new_done = _insert_job(conn, status="COMPLETED", payload={"value": "new@example.org"}, updated_minutes_ago=10 * DAY)
    conn.execute('UPDATE "Job" SET result = %s, error = %s', (Jsonb({"entities": 1}), "boom"))
    conn.commit()

    counts = worker.purge_expired(conn, data_days=180, audit_days=730)

    assert counts["jobs"] == 1
    rows = {r[0]: r[1:] for r in _rows(conn, 'SELECT id, payload, result, error FROM "Job"')}
    assert rows[old_done] == (None, None, None)
    assert rows[old_running][0] == {"value": "run@example.org"}
    assert rows[new_done][0] == {"value": "new@example.org"}
    # A second pass finds nothing left to clear.
    assert worker.purge_expired(conn, data_days=180, audit_days=730)["jobs"] == 0


def test_purge_deletes_old_observations_and_entities_left_without_any(db):
    conn, _ = db
    stale = _insert_entity(conn, "stale@example.org", updated_minutes_ago=200 * DAY)
    _insert_observation(conn, stale, created_minutes_ago=200 * DAY)
    mixed = _insert_entity(conn, "mixed@example.org", updated_minutes_ago=200 * DAY)
    _insert_observation(conn, mixed, created_minutes_ago=200 * DAY)
    _insert_observation(conn, mixed, created_minutes_ago=1 * DAY)
    recent_bare = _insert_entity(conn, "bare@example.org", updated_minutes_ago=1 * DAY)

    counts = worker.purge_expired(conn, data_days=180, audit_days=730)

    assert counts["observations"] == 2
    assert counts["entities"] == 1
    remaining = {r[0] for r in _rows(conn, 'SELECT id FROM "Entity"')}
    assert remaining == {mixed, recent_bare}
    assert _rows(conn, 'SELECT count(*) FROM "Observation" WHERE "entityId" = %s', (mixed,)) == [(1,)]


def test_purge_deletes_old_audit_entries_and_zero_keeps_data(db):
    conn, _ = db
    with conn.cursor() as cur:
        cur.execute('INSERT INTO "AuditLog" (action, at) VALUES (%s, %s), (%s, %s)',
                    ("job.create", _utc(800 * DAY), "job.view_result", _utc(5 * DAY)))
    conn.commit()
    done = _insert_job(conn, status="FAILED", payload={"value": "x@example.org"}, updated_minutes_ago=400 * DAY)

    kept = worker.purge_expired(conn, data_days=0, audit_days=0)
    assert kept == {"jobs": 0, "observations": 0, "relationships": 0, "entities": 0, "audit": 0}

    counts = worker.purge_expired(conn, data_days=0, audit_days=730)
    assert counts["audit"] == 1
    assert _rows(conn, 'SELECT action FROM "AuditLog"') == [("job.view_result",)]
    assert _rows(conn, 'SELECT payload FROM "Job" WHERE id = %s', (done,)) == [({"value": "x@example.org"},)]


def test_relationships_link_entities_and_create_missing_targets(db, monkeypatch):
    conn, _ = db
    reported = [
        {"entity_type": "Person", "entity_value": "Jane Roe (director of 7700000000)", "confidence": 0.9,
         "relationships": [{"type": "director of", "target_type": "Company", "target_value": "7700000000",
                            "confidence": 0.8}]},
        {"entity_type": "Company", "entity_value": "7700000000", "confidence": 0.99,
         "relationships": [{"type": "LOCATED_AT", "target_type": "Location", "target_value": "Synthetic street 1"},
                           {"type": "SELF", "target_type": "Company", "target_value": "7700000000"},
                           {"type": "", "target_type": "Location", "target_value": "ignored"}]},
    ]
    job_id = _run_fake_adapter(conn, monkeypatch, reported)
    assert _job(conn, job_id)[0] == "COMPLETED"
    rels = _rows(conn, '''
        SELECT s.type, s.value, r.type, t.type, t.value, r.confidence, r."jobId", r."sourceId" IS NOT NULL
        FROM "Relationship" r JOIN "Entity" s ON s.id = r."sourceEntityId" JOIN "Entity" t ON t.id = r."targetEntityId"
        ORDER BY r.type''')
    assert rels == [
        ("Person", "Jane Roe (director of 7700000000)", "DIRECTOR_OF", "Company", "7700000000", 0.8, job_id, True),
        ("Company", "7700000000", "LOCATED_AT", "Location", "Synthetic street 1", 0.5, job_id, True),
    ]
    # The target that was not an observation itself gets one, marked as coming from a relationship.
    via = _rows(conn, '''SELECT o.payload->>'via', o."jobId" FROM "Observation" o JOIN "Entity" e ON e.id = o."entityId"
                         WHERE e.type = 'Location' ''')
    assert via == [("relationship", job_id)]
    result = _rows(conn, 'SELECT result FROM "Job" WHERE id = %s', (job_id,))[0][0]
    assert result["relationships"] == 2

    # Reporting the same relationship again updates it instead of adding a row.
    job2 = _run_fake_adapter(conn, monkeypatch, reported[:1])
    assert _rows(conn, 'SELECT count(*), max("jobId") FROM "Relationship" WHERE type = %s', ("DIRECTOR_OF",)) == [(1, job2)]


def test_values_are_normalised_and_metadata_merged(db, monkeypatch):
    conn, _ = db
    _run_fake_adapter(conn, monkeypatch, [
        {"entity_type": "Email", "entity_value": " Ann@Example.ORG ", "metadata": {"a": 1, "b": 1}},
        {"entity_type": "Domain", "entity_value": "Example.org.", "metadata": {"x": 1}},
        {"entity_type": "IPAddress", "entity_value": "2001:DB8:0:0:0:0:0:1"},
    ])
    _run_fake_adapter(conn, monkeypatch, [
        {"entity_type": "Email", "entity_value": "ann@example.org", "metadata": {"b": 2, "c": 3}},
    ])
    rows = _rows(conn, 'SELECT type, value, metadata FROM "Entity" ORDER BY type')
    assert rows == [
        ("Domain", "example.org", {"x": 1}),
        ("Email", "ann@example.org", {"a": 1, "b": 2, "c": 3}),
        ("IPAddress", "2001:db8::1", None),
    ]


def test_observations_record_their_job(db, monkeypatch):
    conn, _ = db
    job_id = _run_fake_adapter(conn, monkeypatch, [{"entity_type": "Email", "entity_value": "j@example.org"}])
    assert _rows(conn, 'SELECT "jobId" FROM "Observation"') == [(job_id,)]


def test_purge_deletes_relationships_not_reported_again(db, monkeypatch):
    conn, _ = db
    _run_fake_adapter(conn, monkeypatch, [
        {"entity_type": "Company", "entity_value": "7700000001",
         "relationships": [{"type": "OWNS", "target_type": "Domain", "target_value": "old.example"},
                           {"type": "OWNS", "target_type": "Domain", "target_value": "new.example"}]},
    ])
    conn.execute('''UPDATE "Relationship" r SET "updatedAt" = %s FROM "Entity" t
                    WHERE t.id = r."targetEntityId" AND t.value = 'old.example' ''', (_utc(200 * DAY),))
    conn.commit()
    counts = worker.purge_expired(conn, data_days=180, audit_days=0)
    assert counts["relationships"] == 1
    assert _rows(conn, '''SELECT t.value FROM "Relationship" r JOIN "Entity" t ON t.id = r."targetEntityId"''') == [
        ("new.example",)
    ]


def test_catalog_refresh_is_queued_once_per_week(db):
    conn, _ = db
    url = "https://example.org/catalog.json"
    monday = datetime(2026, 12, 14, 7, 0, tzinfo=UTC)
    # The file is not published yet: nothing is queued.
    assert not worker.enqueue_catalog_refresh(conn, url, now=monday, reachable=lambda u: False)
    assert worker.enqueue_catalog_refresh(conn, url, now=monday, reachable=lambda u: True)
    rows = _rows(conn, 'SELECT type, status, payload FROM "Job"')
    assert rows == [("ingest_arf", "PENDING", {"file_path": url})]
    # Later the same week: already queued.
    later = datetime(2026, 12, 18, 7, 0, tzinfo=UTC)
    assert not worker.enqueue_catalog_refresh(conn, url, now=later, reachable=lambda u: True)
