"""run_until_idle: the single pass a scheduled (Cloudflare Containers) run makes."""

from datetime import UTC, datetime

import pytest

from meraglym.etl import worker


class _Conn:
    def __init__(self):
        self.closed = False

    def close(self):
        self.closed = True


@pytest.fixture
def calls(monkeypatch):
    monkeypatch.delenv("CATALOG_URL", raising=False)
    log = {"reap": 0, "purge": 0, "claims": 0, "conn": _Conn()}
    pending = [3]  # jobs runnable in this pass

    def claim(conn, heartbeat_connect=None):
        assert conn is log["conn"] and heartbeat_connect is worker.connect
        log["claims"] += 1
        if pending[0] == 0:
            return False
        pending[0] -= 1
        return True

    monkeypatch.setattr(worker, "connect", lambda: log["conn"])
    monkeypatch.setattr(worker, "reap_stale_jobs", lambda conn: log.__setitem__("reap", log["reap"] + 1))
    monkeypatch.setattr(worker, "purge_expired", lambda conn: log.__setitem__("purge", log["purge"] + 1))
    monkeypatch.setattr(worker, "claim_and_process", claim)
    return log


def test_runs_every_runnable_job_then_stops(calls):
    assert worker.run_until_idle() == 3
    assert calls["reap"] == 1 and calls["purge"] == 0
    assert calls["claims"] == 4  # three jobs, then one empty claim
    assert calls["conn"].closed


def test_purges_only_when_asked(calls):
    worker.run_until_idle(purge=True)
    assert calls["purge"] == 1


def test_database_error_propagates_and_closes(calls, monkeypatch):
    def boom(conn, heartbeat_connect=None):
        raise worker.psycopg.OperationalError("db down")

    monkeypatch.setattr(worker, "claim_and_process", boom)
    with pytest.raises(worker.psycopg.OperationalError):
        worker.run_until_idle()
    assert calls["conn"].closed


def test_queues_catalog_refresh_only_when_configured(calls, monkeypatch):
    queued = []
    monkeypatch.setattr(worker, "enqueue_catalog_refresh", lambda conn, url: queued.append(url))
    worker.run_until_idle()
    assert queued == []
    monkeypatch.setenv("CATALOG_URL", "https://example.org/catalog.json")
    worker.run_until_idle()
    assert queued == ["https://example.org/catalog.json"]


@pytest.mark.parametrize(
    ("now", "anchor"),
    [
        (datetime(2026, 12, 14, 6, 0, tzinfo=UTC), datetime(2026, 12, 14, 6, 0, tzinfo=UTC)),  # Monday 06:00
        (datetime(2026, 12, 14, 5, 59, tzinfo=UTC), datetime(2026, 12, 7, 6, 0, tzinfo=UTC)),  # just before
        (datetime(2026, 12, 19, 23, 0, tzinfo=UTC), datetime(2026, 12, 14, 6, 0, tzinfo=UTC)),  # Saturday
    ],
)
def test_catalog_refresh_anchor_is_last_monday_six_utc(now, anchor):
    assert worker.catalog_refresh_anchor(now) == anchor
