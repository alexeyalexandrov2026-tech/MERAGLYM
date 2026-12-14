import contextlib
import json
import os
import sys
import threading
import time
import traceback
from collections.abc import Callable
from datetime import UTC, datetime, timedelta

import psycopg

# Importing the package registers every adapter (see meraglym/osint/__init__.py).
import meraglym.osint  # noqa: F401
from meraglym.db.session import connect
from meraglym.etl.ingest_arf import run_etl
from meraglym.osint._util import PERMANENT_ERROR_PREFIXES, service_error

POLL_INTERVAL = float(os.environ.get("WORKER_POLL_INTERVAL", "2"))
MAX_OBSERVATIONS = int(os.environ.get("WORKER_MAX_OBSERVATIONS", "500"))
ADAPTER_TIMEOUT = float(os.environ.get("WORKER_ADAPTER_TIMEOUT", "1200"))
# A RUNNING job's "updatedAt" is refreshed every HEARTBEAT_INTERVAL seconds while
# its worker is alive. A RUNNING job not refreshed for STALE_AFTER seconds is
# treated as lost (worker crashed, was killed or restarted) and requeued.
HEARTBEAT_INTERVAL = float(os.environ.get("WORKER_HEARTBEAT_INTERVAL", "30"))
STALE_AFTER = float(os.environ.get("WORKER_STALE_AFTER", "300"))
REAP_INTERVAL = float(os.environ.get("WORKER_REAP_INTERVAL", "30"))
# Personal data is kept for a limited time (purge_expired): finished jobs lose
# their payload, result and error, observations are deleted, and so are
# entities left without observations, after DATA_RETENTION_DAYS; audit log
# entries after AUDIT_RETENTION_DAYS. 0 keeps that data forever.
DATA_RETENTION_DAYS = float(os.environ.get("DATA_RETENTION_DAYS", "180"))
AUDIT_RETENTION_DAYS = float(os.environ.get("AUDIT_RETENTION_DAYS", "730"))
PURGE_INTERVAL = float(os.environ.get("WORKER_PURGE_INTERVAL", "3600"))

WORKER_LOST_ERROR = "WORKER_LOST: the job stopped reporting progress while RUNNING (worker crashed or was restarted)."


def _now():
    return datetime.now(UTC)


def _is_permanent(exc: BaseException) -> bool:
    """Only deliberately classified errors (see _util.PERMANENT_ERROR_PREFIXES) skip retries.

    Any other exception, including a bare ValueError such as a JSONDecodeError
    from a tool's output, is treated as transient and keeps its traceback.
    """
    return str(exc).startswith(PERMANENT_ERROR_PREFIXES)


# Adapter.region -> Prisma Region enum used by the "Source" table.
_SOURCE_REGIONS = {"RU": "CIS", "KZ": "CIS", "GLOBAL": "GLOBAL"}


class _Heartbeat:
    """Keep a RUNNING job's "updatedAt" fresh from a separate connection.

    The heartbeat runs in its own thread with its own connection, so it keeps
    beating while the main thread is blocked in an adapter or the ETL.
    reap_stale_jobs() uses the missing beat to tell a dead job from a slow one.

    With ``retry_count`` the beat only refreshes that attempt: once the reaper
    has requeued the job (and raised "retryCount"), this beat no longer keeps a
    later attempt by another worker looking alive.
    """

    def __init__(
        self,
        job_id: int,
        connect_fn: Callable[[], "psycopg.Connection"],
        interval: float | None = None,
        retry_count: int | None = None,
    ):
        self.job_id = job_id
        self._connect = connect_fn
        self.interval = HEARTBEAT_INTERVAL if interval is None else interval
        self.retry_count = retry_count
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._run, name=f"job-{job_id}-heartbeat", daemon=True)

    def __enter__(self):
        self._thread.start()
        return self

    def __exit__(self, *exc):
        self._stop.set()
        self._thread.join(timeout=self.interval + 30)
        return False

    def _run(self):
        conn = None
        while not self._stop.wait(self.interval):
            try:
                if conn is None or conn.closed:
                    conn = self._connect()
                with conn.cursor() as cur:
                    if self.retry_count is None:
                        cur.execute(
                            'UPDATE "Job" SET "updatedAt" = %s WHERE id = %s AND status = %s',
                            (_now(), self.job_id, "RUNNING"),
                        )
                    else:
                        cur.execute(
                            'UPDATE "Job" SET "updatedAt" = %s WHERE id = %s AND status = %s AND "retryCount" = %s',
                            (_now(), self.job_id, "RUNNING", self.retry_count),
                        )
                conn.commit()
            except Exception as e:  # keep beating; the reaper only acts after STALE_AFTER
                print(f"Job {self.job_id} heartbeat failed: {e}", flush=True)
                with contextlib.suppress(Exception):
                    if conn is not None:
                        conn.close()
                conn = None
        if conn is not None:
            with contextlib.suppress(Exception):
                conn.close()


def _run_job(conn, job_id: int, job_type: str, payload: dict) -> dict:
    if job_type == "ingest_arf":
        source = payload.get("file_path", "https://raw.githubusercontent.com/lockfale/OSINT-Framework/master/public/arf.json")
        if not source.startswith(("http://", "https://")):
            script_dir = os.path.dirname(os.path.abspath(__file__))
            source = os.path.abspath(os.path.join(script_dir, source))
        run_etl(source)
        return {"status": "success", "message": f"{source} ingested successfully"}

    if job_type == "run_adapter":
        import asyncio

        from meraglym.intelligence.normalize import (
            normalize_relationship_type,
            normalize_type,
            normalize_value,
        )
        from meraglym.intelligence.resolution import EntityResolutionEngine
        from meraglym.osint.registry import registry

        adapter_id = payload.get("adapter_identifier")
        if not adapter_id:
            raise ValueError("INVALID_INPUT: run_adapter job requires 'adapter_identifier' in payload.")

        adapter = registry.get_adapter(adapter_id)
        started = time.monotonic()
        try:
            observations = asyncio.run(asyncio.wait_for(adapter.execute(payload), ADAPTER_TIMEOUT))
        except TimeoutError:  # asyncio.TimeoutError is TimeoutError on Python 3.11+
            raise service_error(f"adapter '{adapter_id}' did not finish within {int(ADAPTER_TIMEOUT)}s") from None
        total = len(observations)
        truncated = total > MAX_OBSERVATIONS
        observations = observations[:MAX_OBSERVATIONS]
        kept = [obs for obs in observations if obs.get("entity_value")]
        dropped = len(observations) - len(kept)

        # Entities and observations go into the job's transaction; process_job
        # commits them together with COMPLETED, or rolls them back on failure.
        resolution_engine = EntityResolutionEngine(conn, autocommit=False)
        source_id = resolution_engine.ensure_source(adapter_id, _SOURCE_REGIONS.get(getattr(adapter, "region", "GLOBAL"), "GLOBAL"))

        # An observation may list relationships to other entities:
        #   {"type": "DIRECTOR_OF", "target_type": "Company", "target_value": "...", "confidence": 0.9}
        # A target that is not itself an observation of this job is created
        # (or found) and gets an observation of its own, so its origin is known.
        def entity_key(entity_type, value):
            kind = normalize_type(entity_type)
            return kind, normalize_value(kind, str(value))

        obs_keys = [entity_key(o["entity_type"], o["entity_value"]) for o in kept]
        rels = []  # (index of the source observation, relationship, target key)
        for i, obs in enumerate(kept):
            reported = obs.get("relationships")
            for rel in reported if isinstance(reported, list) else []:
                if not isinstance(rel, dict) or not rel.get("type") or not rel.get("target_type"):
                    continue
                if rel.get("target_value") in (None, ""):
                    continue
                rels.append((i, rel, entity_key(rel["target_type"], rel["target_value"])))
        target_keys = sorted({k for _, _, k in rels} - set(obs_keys))
        target_confidence = {
            k: max((r.get("confidence") or 0.0) for _, r, rk in rels if rk == k) or None for k in target_keys
        }

        # Write in (type, value) order so concurrent jobs lock shared entities in
        # the same order (no deadlocks); results keep the adapter's order.
        items = [(obs_keys[i], 0, i) for i in range(len(kept))] + [(k, 1, n) for n, k in enumerate(target_keys)]
        target_ids: dict = {}
        for key, kind, ref in sorted(items):
            if kind == 0:
                obs = kept[ref]
                entity_id = resolution_engine.insert_or_resolve(
                    entity_type=obs["entity_type"],
                    value=str(obs["entity_value"]),
                    metadata=obs.get("metadata"),
                    confidence=obs.get("confidence"),
                    reliability=obs.get("reliability"),
                    aliases=(obs.get("metadata") or {}).get("aliases", [])
                )
                resolution_engine.record_observation(entity_id, source_id, {
                    "job_id": job_id,
                    "adapter": adapter_id,
                    "confidence": obs.get("confidence"),
                    "reliability": obs.get("reliability"),
                    "metadata": obs.get("metadata"),
                })
                obs["resolved_entity_id"] = entity_id
            else:
                entity_id = resolution_engine.insert_or_resolve(
                    entity_type=key[0], value=key[1], confidence=target_confidence[key],
                )
                resolution_engine.record_observation(entity_id, source_id, {
                    "job_id": job_id,
                    "adapter": adapter_id,
                    "via": "relationship",
                    "confidence": target_confidence[key],
                })
                target_ids[key] = entity_id
        ids_by_key = {obs_keys[i]: kept[i]["resolved_entity_id"] for i in range(len(kept))} | target_ids

        links = sorted(
            (kept[i]["resolved_entity_id"], ids_by_key[k], normalize_relationship_type(rel["type"]), rel.get("confidence"))
            for i, rel, k in rels
        )
        linked = 0
        for source_entity, target_entity, rel_type, rel_confidence in links:
            if resolution_engine.link(source_entity, target_entity, rel_type, rel_confidence, source_id, job_id):
                linked += 1

        return {
            "status": "success",
            "adapter": adapter_id,
            "count": len(kept),
            "total": total,
            "truncated": truncated,
            "dropped": dropped,
            "relationships": linked,
            "duration_seconds": round(time.monotonic() - started, 1),
            "observations": kept,
        }

    raise ValueError(f"INVALID_INPUT: Unknown job type: {job_type}")


def process_job(
    conn,
    job_id: int,
    job_type: str,
    payload: dict,
    retry_count: int,
    max_retries: int,
    heartbeat_connect: Callable[[], "psycopg.Connection"] | None = None,
):
    """Run one claimed job and record its outcome.

    ``heartbeat_connect`` opens the connection used by the job's heartbeat;
    without it no heartbeat runs (tests, one-off runs).

    An attempt is identified by ``retry_count``, the job's "retryCount" when it
    was claimed. reap_stale_jobs() raises "retryCount" when it requeues a job
    whose heartbeat stopped, so if this attempt was reaped while it ran, its
    outcome matches no row: it is discarded (entities included) and the job's
    state is left to the reaper and to whichever worker claims it next.
    """
    print(f"Processing job {job_id} of type {job_type} (Attempt {retry_count + 1}/{max_retries + 1})", flush=True)
    try:
        # Mark as running
        with conn.cursor() as cur:
            cur.execute('''
                UPDATE "Job"
                SET status = 'RUNNING', "startedAt" = %s, "updatedAt" = %s
                WHERE id = %s
            ''', (_now(), _now(), job_id))
        conn.commit()

        heartbeat = (
            _Heartbeat(job_id, heartbeat_connect, retry_count=retry_count)
            if heartbeat_connect
            else contextlib.nullcontext()
        )
        with heartbeat:
            result = _run_job(conn, job_id, job_type, payload)

        # Mark as completed, only if this attempt still owns the job.
        with conn.cursor() as cur:
            cur.execute('''
                UPDATE "Job"
                SET status = 'COMPLETED', result = %s, "completedAt" = %s, "updatedAt" = %s
                WHERE id = %s AND status = 'RUNNING' AND "retryCount" = %s
            ''', (json.dumps(result, default=str), _now(), _now(), job_id, retry_count))
            owned = cur.rowcount == 1
        if not owned:
            # The reaper requeued this job while it ran: drop this attempt's
            # entities and observations together with its result.
            conn.rollback()
            print(f"Job {job_id} attempt {retry_count + 1} was requeued while running; its result was discarded.",
                  flush=True)
            return
        conn.commit()
        print(f"Job {job_id} completed successfully.", flush=True)

    except Exception as e:
        conn.rollback()
        error_msg = f"{e!s}\n{traceback.format_exc()}"
        print(f"Job {job_id} failed: {e}", flush=True)

        # Permanent errors (bad input, missing tool/credential) are not retried.
        if _is_permanent(e):
            new_status = 'FAILED'
            error_msg = str(e)
        else:
            new_status = 'RETRY' if retry_count < max_retries else 'FAILED'

        # Like the COMPLETED update, only while this attempt still owns the job.
        # PENDING/RETRY are allowed too: the job is still in them if marking it
        # RUNNING is what failed.
        with conn.cursor() as cur:
            cur.execute('''
                UPDATE "Job"
                SET status = %s, error = %s, "updatedAt" = %s, "retryCount" = "retryCount" + 1
                WHERE id = %s AND "retryCount" = %s AND status IN ('PENDING', 'RETRY', 'RUNNING')
            ''', (new_status, error_msg, _now(), job_id, retry_count))
            owned = cur.rowcount == 1
        conn.commit()
        if not owned:
            print(f"Job {job_id} attempt {retry_count + 1} was requeued while running; its error was discarded.",
                  flush=True)


def reap_stale_jobs(conn, stale_after: float | None = None) -> int:
    """Requeue RUNNING jobs whose worker stopped heartbeating.

    A lost run counts as an attempt: the job goes to RETRY while retries remain
    and to FAILED after that, so a job that kills its worker every time cannot
    loop forever. Returns the number of jobs reaped.
    """
    stale_after = STALE_AFTER if stale_after is None else stale_after
    now = _now()
    with conn.cursor() as cur:
        cur.execute('''
            UPDATE "Job"
            SET status = CASE WHEN "retryCount" < "maxRetries" THEN 'RETRY' ELSE 'FAILED' END,
                error = %s,
                "retryCount" = "retryCount" + 1,
                "updatedAt" = %s
            WHERE status = 'RUNNING'
              AND "updatedAt" < %s
            RETURNING id, status
        ''', (WORKER_LOST_ERROR, now, now - timedelta(seconds=stale_after)))
        reaped = cur.fetchall()
    conn.commit()
    for job_id, status in reaped:
        print(f"Job {job_id} was RUNNING with no heartbeat for over {int(stale_after)}s; marked {status}.", flush=True)
    return len(reaped)


# The catalogue (data/catalog/catalog.json) is rebuilt every Monday at 01:00
# UTC by .github/workflows/catalog-refresh.yml and published to CATALOG_URL.
# From Monday 06:00 UTC on, the first pass that finds no ingest of that URL
# since then queues one, so a pass that is busy or missed only delays it.
CATALOG_REFRESH_WEEKDAY = 0  # Monday
CATALOG_REFRESH_HOUR = 6  # UTC


def catalog_refresh_anchor(now: datetime) -> datetime:
    """The most recent Monday 06:00 UTC at or before `now`."""
    now = now.astimezone(UTC)
    start = now.replace(hour=CATALOG_REFRESH_HOUR, minute=0, second=0, microsecond=0)
    start -= timedelta(days=(start.weekday() - CATALOG_REFRESH_WEEKDAY) % 7)
    if start > now:
        start -= timedelta(days=7)
    return start


def _url_reachable(url: str) -> bool:
    import httpx

    try:
        return httpx.head(url, timeout=20.0, follow_redirects=True).status_code == 200
    except httpx.HTTPError:
        return False


def enqueue_catalog_refresh(
    conn,
    url: str,
    now: datetime | None = None,
    reachable: Callable[[str], bool] = _url_reachable,
) -> bool:
    """Queue this week's catalogue ingest unless one was queued since the anchor.

    Nothing is queued while the published file is unreachable (before the first
    refresh run, or if it was deleted). Returns whether a job was queued.
    """
    now = now or _now()
    anchor = catalog_refresh_anchor(now)
    with conn.cursor() as cur:
        cur.execute(
            'SELECT 1 FROM "Job" WHERE type = %s AND payload->>%s = %s AND "createdAt" >= %s LIMIT 1',
            ("ingest_arf", "file_path", url, anchor),
        )
        if cur.fetchone():
            return False
    if not reachable(url):
        print(f"Catalogue refresh skipped: {url} is not reachable.", flush=True)
        return False
    with conn.cursor() as cur:
        cur.execute(
            'INSERT INTO "Job" (type, status, payload, "createdAt", "updatedAt") VALUES (%s, %s, %s::jsonb, %s, %s)',
            ("ingest_arf", "PENDING", json.dumps({"file_path": url}), now, now),
        )
    conn.commit()
    print(f"Catalogue refresh queued: {url}", flush=True)
    return True


def purge_expired(conn, data_days: float | None = None, audit_days: float | None = None) -> dict:
    """Delete personal data past its retention period. Returns counts per kind.

    Only finished jobs (COMPLETED, FAILED) are cleared, by their last update;
    the job row stays, so counts and timings remain. A relationship not reported
    again within the period is deleted. An entity is deleted when
    it has no observations left and has not changed within the period, which
    also removes its relationships and events (ON DELETE CASCADE).
    """
    data_days = DATA_RETENTION_DAYS if data_days is None else data_days
    audit_days = AUDIT_RETENTION_DAYS if audit_days is None else audit_days
    now = _now()
    counts = {"jobs": 0, "observations": 0, "relationships": 0, "entities": 0, "audit": 0}
    with conn.cursor() as cur:
        if data_days > 0:
            cutoff = now - timedelta(days=data_days)
            cur.execute('''
                UPDATE "Job"
                SET payload = NULL, result = NULL, error = NULL, "updatedAt" = %s
                WHERE status IN ('COMPLETED', 'FAILED')
                  AND "updatedAt" < %s
                  AND (payload IS NOT NULL OR result IS NOT NULL OR error IS NOT NULL)
            ''', (now, cutoff))
            counts["jobs"] = cur.rowcount
            cur.execute('DELETE FROM "Observation" WHERE "createdAt" < %s', (cutoff,))
            counts["observations"] = cur.rowcount
            cur.execute('DELETE FROM "Relationship" WHERE "updatedAt" < %s', (cutoff,))
            counts["relationships"] = cur.rowcount
            cur.execute('''
                DELETE FROM "Entity" e
                WHERE e."updatedAt" < %s
                  AND NOT EXISTS (SELECT 1 FROM "Observation" o WHERE o."entityId" = e.id)
            ''', (cutoff,))
            counts["entities"] = cur.rowcount
        if audit_days > 0:
            cur.execute('DELETE FROM "AuditLog" WHERE at < %s', (now - timedelta(days=audit_days),))
            counts["audit"] = cur.rowcount
    conn.commit()
    if any(counts.values()):
        print(f"Retention: cleared {counts['jobs']} jobs, deleted {counts['observations']} observations, "
              f"{counts['relationships']} relationships, {counts['entities']} entities and "
              f"{counts['audit']} audit entries.", flush=True)
    return counts


def claim_and_process(conn, heartbeat_connect: Callable[[], "psycopg.Connection"] | None = None) -> bool:
    """Claim the oldest runnable job (if any) and process it. Returns True if a job ran."""
    with conn.cursor() as cur:
        # Select the oldest pending or retry job
        # Exponential backoff: base 10 seconds * 2^retryCount
        cur.execute('''
            SELECT id, type, payload, "retryCount", "maxRetries"
            FROM "Job"
            WHERE status = 'PENDING'
               OR (status = 'RETRY' AND "updatedAt" < NOW() - (INTERVAL '10 seconds' * POWER(2, "retryCount")))
            ORDER BY "createdAt" ASC
            LIMIT 1
            FOR UPDATE SKIP LOCKED
        ''')
        job = cur.fetchone()
    if not job:
        conn.rollback()  # end the read transaction; do not sit "idle in transaction"
        return False
    job_id, job_type, payload, retry_count, max_retries = job
    if isinstance(payload, str):
        payload = json.loads(payload)
    elif payload is None:
        payload = {}
    process_job(conn, job_id, job_type, payload, retry_count, max_retries, heartbeat_connect=heartbeat_connect)
    return True


def poll_jobs():
    print("Starting ETL job worker...", flush=True)
    if STALE_AFTER < 3 * HEARTBEAT_INTERVAL:
        print(
            f"Warning: WORKER_STALE_AFTER ({STALE_AFTER}s) is under 3x WORKER_HEARTBEAT_INTERVAL "
            f"({HEARTBEAT_INTERVAL}s); live jobs may be reaped as lost.",
            flush=True,
        )
    conn = None
    backoff = 5
    last_reap = float("-inf")
    last_purge = float("-inf")
    while True:
        try:
            if conn is None or conn.closed:
                conn = connect()
                print("Database connection established.", flush=True)
                backoff = 5
            if time.monotonic() - last_reap >= REAP_INTERVAL:
                reap_stale_jobs(conn)
                last_reap = time.monotonic()
            if time.monotonic() - last_purge >= PURGE_INTERVAL:
                purge_expired(conn)
                last_purge = time.monotonic()
            if claim_and_process(conn, heartbeat_connect=connect):
                continue  # immediately look for the next job
        except (psycopg.OperationalError, psycopg.InterfaceError) as e:
            print(f"Database connection lost: {e}; reconnecting in {backoff}s", flush=True)
            with contextlib.suppress(Exception):
                if conn is not None:
                    conn.close()
            conn = None
            time.sleep(backoff)
            backoff = min(backoff * 2, 60)
            continue
        except Exception as e:
            print(f"Worker polling error: {e}", flush=True)
            try:
                conn.rollback()
            except Exception:
                conn = None
            time.sleep(5)
        time.sleep(POLL_INTERVAL)


def run_until_idle(purge: bool = False) -> int:
    """One pass for a scheduled run (Cloudflare Containers, cron): reap lost jobs,
    optionally purge expired data, queue the weekly catalogue ingest when
    CATALOG_URL is set and it is due, run every job that is runnable now, then return
    how many ran. RETRY jobs whose backoff has not elapsed wait for the next pass.
    Database errors propagate, so the process exits non-zero and the run is logged."""
    conn = connect()
    try:
        reap_stale_jobs(conn)
        if purge:
            purge_expired(conn)
        catalog_url = os.environ.get("CATALOG_URL")
        if catalog_url:
            enqueue_catalog_refresh(conn, catalog_url)
        ran = 0
        while claim_and_process(conn, heartbeat_connect=connect):
            ran += 1
        return ran
    finally:
        with contextlib.suppress(Exception):
            conn.close()


if __name__ == "__main__":
    if "--once" in sys.argv[1:]:
        count = run_until_idle(purge=os.environ.get("WORKER_PURGE") == "1")
        print(f"Worker pass finished: {count} job(s) run.", flush=True)
    else:
        poll_jobs()
