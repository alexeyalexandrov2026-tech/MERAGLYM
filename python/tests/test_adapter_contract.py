"""The web UI (src/lib/jobAdapters.ts) and the worker must offer the same adapters.

A job the UI can create but the worker does not know fails with INVALID_INPUT;
an adapter the worker has but the UI lacks can never be queued.
"""
import re
from pathlib import Path

from meraglym.osint import ALL_ADAPTER_IDENTIFIERS

JOB_ADAPTERS_TS = Path(__file__).resolve().parents[2] / "src" / "lib" / "jobAdapters.ts"


def _ui_adapter_ids() -> list:
    source = JOB_ADAPTERS_TS.read_text(encoding="utf-8")
    block = source[source.index("export const JOB_ADAPTERS"):]
    block = block[: block.index("] as const;")]
    return re.findall(r'\{\s*id:\s*"([a-z0-9_]+)"', block)


def test_ui_and_worker_list_the_same_adapters():
    ui_ids = _ui_adapter_ids()
    assert len(ui_ids) == len(set(ui_ids)), "duplicate adapter id in JOB_ADAPTERS"
    assert set(ui_ids) == set(ALL_ADAPTER_IDENTIFIERS), (
        f"only in UI: {sorted(set(ui_ids) - set(ALL_ADAPTER_IDENTIFIERS))}; "
        f"only in worker: {sorted(set(ALL_ADAPTER_IDENTIFIERS) - set(ui_ids))}"
    )
