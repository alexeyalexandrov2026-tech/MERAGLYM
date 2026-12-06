"""Worker and entity-resolution tests against a real PostgreSQL.

Set TEST_DATABASE_URL to a disposable database to run them (CI starts a
postgres service for this). Each test works in its own temporary schema, whose
"Job" and "Entity" tables mirror prisma/schema.prisma, including the
(type, value) unique key that the mocked-cursor tests cannot exercise.
"""
import os
import time
import uuid
from datetime import datetime, timedelta, timezone

import psycopg
import pytest
from psycopg.types.json import Jsonb

from meraglym.etl import worker
from meraglym.intelligence.resolution import EntityResolutionEngine
from meraglym.osint.cis import mvd

TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not TEST_DATABASE_URL, reason="TEST_DATABASE_URL is not set")

DDL = '''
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
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL
);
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
    return datetime.now(timezone.utc) - timedelta(minutes=minutes_ago)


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
