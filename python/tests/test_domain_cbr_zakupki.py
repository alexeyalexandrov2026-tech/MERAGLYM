"""cbr_warning_list, zakupki_check, domain_recon and typosquat_check on synthetic inputs (no network, no tools)."""
import json
import os

import pytest

from meraglym.osint.cis import cbr, zakupki
from meraglym.osint.cis.cbr import CbrWarningListAdapter
from meraglym.osint.cis.zakupki import ZakupkiAdapter, parse_results
from meraglym.osint.general import domain_recon, typosquat
from meraglym.osint.general._domain import require_domain
from meraglym.osint.general.domain_recon import DomainReconAdapter
from meraglym.osint.general.typosquat import TyposquatAdapter


class _FakeResponse:
    def __init__(self, text="", content=b"", url=""):
        self.text = text
        self.content = content
        self.url = url

    def raise_for_status(self):
        return None


class _FakeClient:
    def __init__(self, responder):
        self.responder = responder
        self.calls = []

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    async def get(self, url, params=None):
        self.calls.append((url, params))
        return self.responder(url, params)


# --- domain input ---------------------------------------------------------------------------------

@pytest.mark.parametrize("raw,expected", [
    ("Example.COM", "example.com"),
    ("https://sub.example.com/path?q=1", "sub.example.com"),
    ("example.com.", "example.com"),
    ("xn--80ak6aa92e.xn--p1ai", "xn--80ak6aa92e.xn--p1ai"),
])
def test_require_domain_accepts(raw, expected):
    assert require_domain({"value": raw}) == expected


@pytest.mark.parametrize("raw", ["-oexample.com", "example", "1.2.3.4", "user@example.com", "example.com:8080",
                                 "exa mple.com", "a..com"])
def test_require_domain_rejects(raw):
    with pytest.raises(ValueError, match="INVALID_INPUT"):
        require_domain({"value": raw})


# --- cbr_warning_list -----------------------------------------------------------------------------

LISTED_INN = "1111111111"
CLONED_INN = "2222222222"


def _warning_list(extra_rows=10_000):
    rows = [
        {"Id": 1, "DT": "2026-01-10", "Name": "ООО «Пример»", "INN": LISTED_INN,
         "Sign": 'Признаки "финансовой пирамиды", Признаки нелегального кредитора', "Closed": False,
         "OrgType": "Юридическое лицо", "Site": "example.com", "Comment": None},
        {"Id": 2, "DT": "2026-02-01", "Name": "ООО «Легальное»", "INN": CLONED_INN,
         "Sign": "Признаки нелегального кредитора", "Closed": True, "OrgType": "Юридическое лицо",
         "Site": None, "Comment": "Использует данные легального участника"},
    ]
    # Filler records so the sanity minimums pass: web projects without an INN, and a few with one.
    rows += [{"Id": 100 + i, "DT": "2025-01-01", "Name": f"Проект {i}", "INN": f"9{i:09d}" if i < 2000 else None,
              "Sign": "Признаки нелегального кредитора", "Closed": False, "OrgType": "Интернет-проект"}
             for i in range(extra_rows)]
    return json.dumps({"RC": rows}).encode("utf-8")


@pytest.fixture
def cbr_client(monkeypatch):
    def install(body):
        monkeypatch.setattr(cbr, "_cache", {"loaded_at": 0.0, "by_inn": None, "total": 0})
        client = _FakeClient(lambda url, params: _FakeResponse(content=body))
        monkeypatch.setattr(cbr, "ru_http_client", lambda **kwargs: client)
        return client
    return install


@pytest.mark.asyncio
async def test_cbr_listed_inn(cbr_client):
    cbr_client(_warning_list())
    obs = await CbrWarningListAdapter().execute({"value": LISTED_INN})
    summary, record = obs
    assert summary["metadata"]["listed"] is True and summary["metadata"]["records"] == 1
    md = record["metadata"]
    assert md["signs"] == ['Признаки "финансовой пирамиды"', "Признаки нелегального кредитора"]
    assert md["impersonation"] is False and record["confidence"] == 0.95
    assert md["url"].endswith("?id=1")


@pytest.mark.asyncio
async def test_cbr_impersonation_is_not_a_finding_against_owner(cbr_client):
    cbr_client(_warning_list())
    summary, record = await CbrWarningListAdapter().execute({"value": CLONED_INN})
    assert summary["metadata"]["listed"] is False
    assert summary["metadata"]["impersonation_records"] == 1
    assert record["metadata"]["impersonation"] is True and record["confidence"] < 0.5


@pytest.mark.asyncio
async def test_cbr_not_listed_and_cached(cbr_client):
    client = cbr_client(_warning_list())
    obs = await CbrWarningListAdapter().execute({"value": "3333333333"})
    assert len(obs) == 1 and obs[0]["metadata"]["listed"] is False
    await CbrWarningListAdapter().execute({"value": LISTED_INN})
    assert len(client.calls) == 1  # second lookup served from the cache


@pytest.mark.asyncio
async def test_cbr_truncated_list_is_not_trusted(cbr_client):
    cbr_client(_warning_list(extra_rows=50))
    with pytest.raises(RuntimeError, match="REQUIRES_EXTERNAL_SERVICE"):
        await CbrWarningListAdapter().execute({"value": "3333333333"})


# --- zakupki_check --------------------------------------------------------------------------------

RNP_PAGE = """
<div class="search-results__total">2 записи</div>
<div class="registry-entry__header-mid__number">
  <a href="/epz/dishonestsupplier/view/info.html?id=1" target="_blank">№ РНП.0001</a>
</div>
<div class="registry-entry__header-mid__number"><a href="https://zakupki.gov.ru/x?id=2">№&nbsp;РНП.0002</a></div>
"""
CONTRACTS_PAGE = '<div class="search-results__total">более 1&nbsp;000 записей</div>'
EMPTY_PAGE = "<div class=\"noRecords\">Поиск не дал результатов</div>"


def test_parse_results_counts_and_links():
    rnp = parse_results(RNP_PAGE)
    assert rnp["total"] == 2 and rnp["at_least"] is False
    assert rnp["entries"][0] == {"number": "РНП.0001",
                                 "url": "https://zakupki.gov.ru/epz/dishonestsupplier/view/info.html?id=1"}
    contracts = parse_results(CONTRACTS_PAGE)
    assert contracts["total"] == 1000 and contracts["at_least"] is True
    assert parse_results(EMPTY_PAGE)["total"] == 0


def test_parse_results_rejects_unknown_page():
    with pytest.raises(RuntimeError, match="REQUIRES_EXTERNAL_SERVICE"):
        parse_results("<html><body>Проверка браузера…</body></html>")


@pytest.mark.asyncio
async def test_zakupki_adapter(monkeypatch):
    def respond(url, params):
        page = RNP_PAGE if "dishonestsupplier" in url else CONTRACTS_PAGE
        return _FakeResponse(text=page, url=f"{url}?searchString={params['searchString']}")
    client = _FakeClient(respond)
    monkeypatch.setattr(zakupki, "ru_http_client", lambda **kwargs: client)
    (obs,) = await ZakupkiAdapter().execute({"value": "4444444444"})
    md = obs["metadata"]
    assert md["in_dishonest_supplier_register"] is True
    assert md["rnp"]["total"] == 2 and md["contracts"]["at_least"] is True
    assert all(params["searchString"] == "4444444444" for _, params in client.calls)


# --- domain_recon ---------------------------------------------------------------------------------

def _fake_tools(monkeypatch, module, outputs):
    """Make find_executable find the named tools and run_tool replay canned output."""
    monkeypatch.setattr(module, "find_executable", lambda name, env=None: f"/bin/{name}" if name in outputs else None)
    calls = []

    async def run_tool(cmd, **kwargs):
        calls.append(cmd)
        return outputs[os.path.basename(cmd[0])](cmd)
    monkeypatch.setattr(module, "run_tool", run_tool)
    return calls


def _subfinder(cmd):
    lines = [{"host": "www.example.com", "source": "crtsh"}, {"host": "API.example.com.", "source": "otx"},
             {"host": "evil.example.org", "source": "crtsh"}]
    return 0, "\n".join(json.dumps(x) for x in lines) + "\nnot json\n", ""


def _harvester(cmd):
    out = cmd[cmd.index("-f") + 1]
    with open(os.path.splitext(out)[0] + ".json", "w", encoding="utf-8") as f:
        json.dump({"hosts": ["www.example.com:192.0.2.1", "mail.example.com"], "emails": ["info@example.com",
                   "someone@other.org"], "ips": ["192.0.2.1"], "asns": ["AS64500"]}, f)
    return 0, "", ""


@pytest.mark.asyncio
async def test_domain_recon_merges_tools(monkeypatch):
    _fake_tools(monkeypatch, domain_recon, {"subfinder": _subfinder, "theHarvester": _harvester})
    obs = await DomainReconAdapter().execute({"value": "example.com"})
    summary = obs[0]["metadata"]
    assert summary["tools_run"] == ["subfinder", "theHarvester"] and summary["tools_missing"] == []
    hosts = {o["entity_value"]: o["metadata"] for o in obs[1:] if o["entity_type"] == "Domain"}
    assert set(hosts) == {"api.example.com", "mail.example.com", "www.example.com"}  # out-of-scope host dropped
    assert hosts["www.example.com"]["ips"] == ["192.0.2.1"]
    assert hosts["www.example.com"]["reported_by"] == ["subfinder:crtsh", "theHarvester"]
    assert [o["entity_value"] for o in obs if o["entity_type"] == "Email"] == ["info@example.com"]


@pytest.mark.asyncio
async def test_domain_recon_runs_with_one_tool(monkeypatch):
    _fake_tools(monkeypatch, domain_recon, {"subfinder": _subfinder})
    obs = await DomainReconAdapter().execute({"value": "example.com"})
    assert obs[0]["metadata"]["tools_missing"] == ["theHarvester"]
    assert obs[0]["metadata"]["subdomain_count"] == 2


@pytest.mark.asyncio
async def test_domain_recon_all_tools_failing_is_service_error(monkeypatch):
    _fake_tools(monkeypatch, domain_recon, {"subfinder": lambda cmd: (1, "", "boom")})
    with pytest.raises(RuntimeError, match="REQUIRES_EXTERNAL_SERVICE"):
        await DomainReconAdapter().execute({"value": "example.com"})


# --- typosquat_check ------------------------------------------------------------------------------

DNSTWIST_JSON = json.dumps([
    {"fuzzer": "*original", "domain": "example.com", "dns_a": ["192.0.2.1"]},
    {"fuzzer": "addition", "domain": "examplea.com", "dns_a": ["192.0.2.2"]},
    {"fuzzer": "homoglyph", "domain": "examp1e.com", "dns_a": ["192.0.2.3"], "dns_mx": ["mx.examp1e.com"],
     "dns_ns": ["!ServFail"]},
])


@pytest.mark.asyncio
async def test_typosquat_orders_mail_capable_first(monkeypatch):
    calls = _fake_tools(monkeypatch, typosquat, {"dnstwist": lambda cmd: (0, DNSTWIST_JSON, "")})
    obs = await TyposquatAdapter().execute({"value": "example.com"})
    assert obs[0]["metadata"]["registered_lookalikes"] == 2 and obs[0]["metadata"]["with_mail_server"] == 1
    assert [o["entity_value"] for o in obs[1:]] == ["examp1e.com", "examplea.com"]
    assert obs[1]["metadata"]["has_mail_server"] is True and obs[1]["metadata"]["dns_ns"] == []
    assert calls[0][-1] == "example.com"


@pytest.mark.asyncio
async def test_typosquat_non_json_is_service_error(monkeypatch):
    _fake_tools(monkeypatch, typosquat, {"dnstwist": lambda cmd: (2, "usage: dnstwist", "error")})
    with pytest.raises(RuntimeError, match="REQUIRES_EXTERNAL_SERVICE"):
        await TyposquatAdapter().execute({"value": "example.com"})
