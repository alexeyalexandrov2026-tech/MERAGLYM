"""Every adapter must be registered and must fail with a classified error when its
dependency / credential is missing (never "not found in registry")."""
import pytest

from meraglym import osint
from meraglym.etl import worker
from meraglym.osint import ALL_ADAPTER_IDENTIFIERS, registry

TOOL_ENV = ["SPIDERFOOT_PATH", "TORBOT_PATH", "GEOWIFI_PATH", "CCTVSCAN_PATH", "SOCIAL_ANALYZER_PATH",
            "MAIGRET_PATH", "HOLEHE_PATH", "GHUNT_PATH", "MERAGLYM_TOOLS_BIN", "OPENCTI_URL", "OPENCTI_TOKEN",
            "ETHERSCAN_API_KEY", "BLOCKCHAIN_API_KEY", "SUBFINDER_PATH", "THEHARVESTER_PATH", "DNSTWIST_PATH"]


def test_all_26_adapters_registered():
    assert len(ALL_ADAPTER_IDENTIFIERS) == 26
    assert set(registry.identifiers()) == set(ALL_ADAPTER_IDENTIFIERS)
    for ident in ALL_ADAPTER_IDENTIFIERS:
        assert registry.get_adapter(ident).identifier == ident


def test_worker_imports_full_registry():
    assert set(ALL_ADAPTER_IDENTIFIERS) <= set(registry.identifiers())
    assert worker.meraglym.osint is osint


def test_unknown_adapter_is_permanent_error():
    with pytest.raises(ValueError) as e:
        registry.get_adapter("nope")
    assert worker._is_permanent(e.value)


def test_reregistering_same_class_is_idempotent():
    cls = type(registry.get_adapter("stix_ingest"))
    registry.register(cls)
    assert registry.get_adapter("stix_ingest")


@pytest.fixture
def bare_env(monkeypatch, tmp_path):
    for k in TOOL_ENV:
        monkeypatch.delenv(k, raising=False)
    monkeypatch.setenv("PATH", str(tmp_path))  # no external binaries
    monkeypatch.setenv("GHUNT_CREDS_PATH", str(tmp_path / "missing-creds"))


CASES = [
    ("holehe_recon", {"value": "a@example.com"}, "EXTERNAL_DEPENDENCY_UNAVAILABLE"),
    ("social_recon", {"value": "example_user"}, "EXTERNAL_DEPENDENCY_UNAVAILABLE"),
    ("email_recon", {"value": "a@example.com"}, "EXTERNAL_DEPENDENCY_UNAVAILABLE"),
    ("geospatial_mapper", {"value": "00:0C:42:1F:65:E9"}, "EXTERNAL_DEPENDENCY_UNAVAILABLE"),
    ("spiderfoot_meta", {"value": "example.com"}, "EXTERNAL_DEPENDENCY_UNAVAILABLE"),
    ("domain_recon", {"value": "example.com"}, "EXTERNAL_DEPENDENCY_UNAVAILABLE"),
    ("typosquat_check", {"value": "example.com"}, "EXTERNAL_DEPENDENCY_UNAVAILABLE"),
    ("darkweb_mapper", {"value": "http://" + "a" * 56 + ".onion"}, "EXTERNAL_DEPENDENCY_UNAVAILABLE"),
    ("camera_recon", {"value": "192.168.1.10"}, "EXTERNAL_DEPENDENCY_UNAVAILABLE"),
    ("opencti_connector", {"value": "1.2.3.4"}, "REQUIRES_USER_CREDENTIAL"),
    ("crypto_recon", {"value": "0x" + "1" * 40}, "REQUIRES_USER_CREDENTIAL"),
]


@pytest.mark.asyncio
@pytest.mark.parametrize("ident,payload,prefix", CASES)
async def test_missing_dependency_is_classified(bare_env, ident, payload, prefix):
    with pytest.raises(RuntimeError) as e:
        await registry.get_adapter(ident).execute(payload)
    assert str(e.value).startswith(prefix)
    assert worker._is_permanent(e.value)


@pytest.mark.asyncio
@pytest.mark.parametrize("ident", ["egrul_registry", "fns_tax", "efrsb_bankruptcy", "fssp_check", "kad_arbitr",
                                   "rfsd_financials", "cbr_warning_list", "zakupki_check"])
async def test_ru_registries_validate_inn(ident):
    with pytest.raises(ValueError, match="INVALID_INPUT"):
        await registry.get_adapter(ident).execute({"value": "not-an-inn"})


@pytest.mark.asyncio
async def test_camera_refuses_public_targets(monkeypatch):
    monkeypatch.delenv("CAMERA_SCAN_ALLOW_PUBLIC", raising=False)
    with pytest.raises(ValueError, match="public"):
        await registry.get_adapter("camera_recon").execute({"value": "8.8.8.8"})


@pytest.mark.asyncio
@pytest.mark.parametrize("target", ["127.0.0.1", "::1", "169.254.169.254", "0.0.0.0", "224.0.0.1", "240.0.0.1"])
async def test_camera_refuses_host_local_targets(monkeypatch, target):
    monkeypatch.delenv("CAMERA_SCAN_ALLOW_LOCAL", raising=False)
    monkeypatch.setenv("CAMERA_SCAN_ALLOW_PUBLIC", "1")  # does not unlock local addresses
    with pytest.raises(ValueError, match="INVALID_INPUT") as e:
        await registry.get_adapter("camera_recon").execute({"value": target})
    assert worker._is_permanent(e.value)


@pytest.mark.asyncio
async def test_camera_allows_loopback_when_enabled(bare_env, monkeypatch):
    monkeypatch.setenv("CAMERA_SCAN_ALLOW_LOCAL", "1")
    with pytest.raises(RuntimeError, match="EXTERNAL_DEPENDENCY_UNAVAILABLE"):
        await registry.get_adapter("camera_recon").execute({"value": "127.0.0.1"})


@pytest.mark.asyncio
async def test_metadata_rejects_paths_outside_upload_dir(tmp_path, monkeypatch):
    monkeypatch.setenv("METADATA_UPLOAD_DIR", str(tmp_path))
    with pytest.raises(ValueError, match="INVALID_INPUT"):
        await registry.get_adapter("metadata_extractor").execute({"value": "../../etc/passwd"})


class _Cur:
    def __init__(self, row):
        self.row, self.queries, self.params = row, [], []
        self.rowcount = 1  # every UPDATE finds the job

    def execute(self, q, p=None):
        self.queries.append(q)
        self.params.append(p)

    def fetchone(self):
        return self.row

    def __enter__(self):
        return self

    def __exit__(self, *a):
        pass


class _Conn:
    def __init__(self, row=None):
        self.cur, self.rolled, self.committed = _Cur(row), 0, 0

    def cursor(self):
        return self.cur

    def rollback(self):
        self.rolled += 1

    def commit(self):
        self.committed += 1


def test_idle_poll_ends_transaction():
    conn = _Conn(row=None)
    assert worker.claim_and_process(conn) is False
    assert conn.rolled == 1


def test_permanent_error_marks_failed_without_retry():
    conn = _Conn()
    worker.process_job(conn, 9, "run_adapter", {"adapter_identifier": "does_not_exist"}, 0, 3)
    # the failure UPDATE sets status FAILED immediately (no RETRY for unknown adapters)
    assert conn.cur.params[-1][0] == "FAILED"
    assert "not found in registry" in conn.cur.params[-1][1]


def test_ru_geo_block_without_proxy_is_permanent(monkeypatch):
    from meraglym.osint._util import ru_service_error
    monkeypatch.delenv("RU_PROXY_URL", raising=False)
    err = ru_service_error("kad.arbitr.ru", Exception("451"))
    assert str(err).startswith("GEO_BLOCKED") and worker._is_permanent(err)
    monkeypatch.setenv("RU_PROXY_URL", "socks5://127.0.0.1:1")
    err = ru_service_error("kad.arbitr.ru", Exception("timeout"))
    assert str(err).startswith("REQUIRES_EXTERNAL_SERVICE") and not worker._is_permanent(err)


def test_assert_public_url_blocks_internal_hosts():
    import pytest

    from meraglym.osint._util import assert_public_url

    for url in ("http://127.0.0.1:8787/", "http://169.254.169.254/metadata", "http://10.0.0.4/", "file:///etc/passwd", "http://localhost/"):
        with pytest.raises(ValueError):
            assert_public_url(url)


def test_argv_option_injection_rejected():
    import asyncio

    import pytest

    from meraglym.osint.general.holehe import HoleheAdapter
    from meraglym.osint.general.social import SocialMediaAdapter

    with pytest.raises(ValueError):
        asyncio.run(SocialMediaAdapter().execute({"value": "--db"}))
    with pytest.raises(ValueError):
        asyncio.run(HoleheAdapter().execute({"value": "-x@example.com"}))


def test_run_tool_killed_on_outer_cancel():
    import asyncio
    import os
    import sys
    import time

    from meraglym.osint._util import run_tool

    marker = f"/tmp/meraglym-runtool-{os.getpid()}"

    async def main():
        try:
            await asyncio.wait_for(
                run_tool([sys.executable, "-c", f"import time; time.sleep(1.5); open('{marker}','w').write('x')"], timeout=60),
                timeout=0.3,
            )
        except TimeoutError:
            pass

    asyncio.run(main())
    time.sleep(2)
    assert not os.path.exists(marker)


def test_stix_maps_common_types_and_relationships():
    import asyncio

    from meraglym.osint.general.stix import StixAdapter

    objs = [
        {"type": "intrusion-set", "id": "intrusion-set--1", "name": "APT28", "aliases": ["Fancy Bear"]},
        {"type": "malware", "id": "malware--1", "name": "X-Agent"},
        {"type": "indicator", "id": "indicator--1", "pattern": "[ipv4-addr:value = '1.2.3.4']"},
        {"type": "ipv4-addr", "id": "ipv4-addr--1", "value": "1.2.3.4"},
        {"type": "campaign", "id": "campaign--1"},
        {"type": "relationship", "source_ref": "intrusion-set--1", "target_ref": "malware--1", "relationship_type": "uses"},
    ]
    obs = asyncio.run(StixAdapter().execute({"objects": objs}))
    kinds = {(o["entity_type"], o["entity_value"]) for o in obs}
    assert ("ThreatActor", "APT28") in kinds and ("Malware", "X-Agent") in kinds and ("IPAddress", "1.2.3.4") in kinds
    assert any(o["entity_type"] == "Indicator" for o in obs)
    assert not any(o["entity_value"] is None for o in obs)
    apt = next(o for o in obs if o["entity_value"] == "APT28")
    assert apt["relationships"] == [{"type": "uses", "target_type": "Malware", "target_value": "X-Agent"}]
    assert "relationships" not in apt["metadata"]
    # A simple equality pattern links the indicator to the observable it names.
    indicator = next(o for o in obs if o["entity_type"] == "Indicator")
    assert indicator["relationships"] == [
        {"type": "BASED_ON", "target_type": "IPAddress", "target_value": "1.2.3.4", "confidence": 0.9}
    ]


def test_stix_relationship_confidence_and_complex_patterns():
    import asyncio

    from meraglym.osint.general.stix import StixAdapter

    objs = [
        {"type": "malware", "id": "malware--1", "name": "Dropper"},
        {"type": "domain-name", "id": "domain-name--1", "value": "c2.example"},
        {"type": "indicator", "id": "indicator--1",
         "pattern": "[ipv4-addr:value = '1.2.3.4' OR ipv4-addr:value = '5.6.7.8']"},
        {"type": "relationship", "source_ref": "malware--1", "target_ref": "domain-name--1",
         "relationship_type": "communicates-with", "confidence": 70},
        {"type": "relationship", "source_ref": "malware--1", "target_ref": "missing--1", "relationship_type": "uses"},
        {"type": "relationship", "source_ref": "malware--1", "target_ref": "domain-name--1", "relationship_type": ""},
    ]
    obs = asyncio.run(StixAdapter().execute({"objects": objs}))
    dropper = next(o for o in obs if o["entity_value"] == "Dropper")
    assert dropper["relationships"] == [
        {"type": "communicates-with", "target_type": "Domain", "target_value": "c2.example", "confidence": 0.7}
    ]
    indicator = next(o for o in obs if o["entity_type"] == "Indicator")
    assert "relationships" not in indicator


def test_stix_files_without_a_hash_stay_distinct():
    import asyncio

    from meraglym.osint.general.stix import StixAdapter

    objs = [
        {"type": "file", "id": "file--1", "name": "setup.exe", "size": 100},
        {"type": "file", "id": "file--2", "name": "setup.exe", "size": 200},
        {"type": "file", "id": "file--3", "name": "setup.exe", "hashes": {"SHA-256": "ab" * 32}},
        {"type": "file", "name": "orphan.exe"},
    ]
    obs = asyncio.run(StixAdapter().execute({"objects": objs}))
    values = [o["entity_value"] for o in obs if o["entity_type"] == "File"]
    assert values == ["setup.exe [file--1]", "setup.exe [file--2]", "ab" * 32]
