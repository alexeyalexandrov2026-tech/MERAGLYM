import asyncio
import json

import pytest

from meraglym.etl import worker
from meraglym.osint.registry import registry
from tests.test_worker import DummyConnection


class _Adapter:
    region = "GLOBAL"

    def __init__(self, behaviour):
        self.behaviour = behaviour

    async def execute(self, payload):
        return await self.behaviour()


def _run(monkeypatch, behaviour, retry_count=0):
    monkeypatch.setattr(registry, "get_adapter", lambda identifier: _Adapter(behaviour))
    conn = DummyConnection()
    worker.process_job(conn, 1, "run_adapter", {"adapter_identifier": "x"}, retry_count=retry_count, max_retries=3)
    status, error = conn.cursor_obj.params[-1][:2]
    return status, error


def test_parse_error_from_tool_output_is_retried_with_traceback(monkeypatch):
    async def broken_output():
        return json.loads("not json")

    status, error = _run(monkeypatch, broken_output)
    assert status == "RETRY"  # used to be FAILED: any ValueError counted as bad input
    assert "Traceback" in error and "JSONDecodeError" in error


def test_invalid_input_fails_at_once_with_a_clean_message(monkeypatch):
    async def bad_input():
        raise ValueError("INVALID_INPUT: 'value' is required.")

    status, error = _run(monkeypatch, bad_input)
    assert (status, error) == ("FAILED", "INVALID_INPUT: 'value' is required.")


def test_adapter_timeout_is_retried_with_a_named_message(monkeypatch):
    async def too_slow():
        await asyncio.sleep(5)
        return []

    monkeypatch.setattr(worker, "ADAPTER_TIMEOUT", 0.05)
    status, error = _run(monkeypatch, too_slow)
    assert status == "RETRY"
    assert error.startswith("REQUIRES_EXTERNAL_SERVICE: adapter 'x' did not finish within 0s")


def test_missing_adapter_identifier_and_unknown_job_type_are_permanent():
    assert worker._is_permanent(ValueError("INVALID_INPUT: run_adapter job requires 'adapter_identifier' in payload."))
    assert not worker._is_permanent(ValueError("invalid literal for int() with base 10: 'x'"))
    conn = DummyConnection()
    worker.process_job(conn, 2, "no_such_type", {}, retry_count=0, max_retries=3)
    assert conn.cursor_obj.params[-1][0] == "FAILED"


@pytest.mark.parametrize("payload", [{"objects": "nope"}, {"objects": []}])
def test_stix_payload_errors_are_classified_as_invalid_input(payload):
    from meraglym.osint.general.stix import StixAdapter

    with pytest.raises(ValueError) as e:
        asyncio.run(StixAdapter().execute(payload))
    assert worker._is_permanent(e.value)


def test_missing_arf_file_fails_at_once(tmp_path):
    conn = DummyConnection()
    missing = str(tmp_path / "missing-arf.json")
    worker.process_job(conn, 1, "ingest_arf", {"file_path": missing}, retry_count=0, max_retries=3)
    status, error = conn.cursor_obj.params[-1][:2]
    assert status == "FAILED"  # used to be retried three times
    assert error.startswith("INVALID_INPUT: file") and "missing-arf.json" in error
