"""kz_goszakup_rnu and kz_kgd_risk on synthetic inputs (no network). The БИН values are made up but checksum-valid."""
import pytest

from meraglym.osint.cis import kz_goszakup, kz_kgd
from meraglym.osint.cis._kz import bin_iin_checksum_ok, require_bin_iin
from meraglym.osint.cis.kz_goszakup import (
    KzGoszakupRnuAdapter,
    parse_records,
    parse_search,
)
from meraglym.osint.cis.kz_kgd import KzKgdRiskAdapter

LISTED = "111140000008"
CLEAN = "222240000007"


class _FakeResponse:
    def __init__(self, text="", json_data=None, status_code=200):
        self.text = text
        self._json = json_data
        self.status_code = status_code

    def raise_for_status(self):
        return None

    def json(self):
        if self._json is None:
            raise ValueError("no json")
        return self._json


class _FakeClient:
    def __init__(self, responder):
        self.responder = responder
        self.calls = []

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    async def get(self, url, params=None, headers=None):
        self.calls.append(("GET", url, params, headers))
        return self.responder("GET", url, params)

    async def post(self, url, json=None, headers=None):
        self.calls.append(("POST", url, json, headers))
        return self.responder("POST", url, json)


# --- БИН/ИИН --------------------------------------------------------------------------------------

def test_checksum():
    assert bin_iin_checksum_ok(LISTED) and bin_iin_checksum_ok("123456789013")
    assert not bin_iin_checksum_ok("123456789012")


@pytest.mark.parametrize("raw", ["123456789012", "12345678901", "7707083893", "abcdefghijkl", ""])
def test_require_bin_iin_rejects(raw):
    with pytest.raises(ValueError, match="INVALID_INPUT"):
        require_bin_iin({"value": raw})


@pytest.mark.asyncio
@pytest.mark.parametrize("adapter", [KzGoszakupRnuAdapter, KzKgdRiskAdapter])
async def test_adapters_validate_before_network(adapter):
    with pytest.raises(ValueError, match="INVALID_INPUT"):
        await adapter().execute({"value": "123456789012"})


# --- goszakup РНУ ---------------------------------------------------------------------------------

SEARCH_HIT = f"""
<div>Показано c 1 по 1 из 1 записей</div>
<a href="https://old.goszakup.gov.kz/ru/registry/rnu/1/{LISTED}"> ТОО "Пример" </a>
"""
SEARCH_MISS = "<div>Показано c 1 по 0 из 0 записей</div>"
RECORDS_PAGE = f"""
<table id="search-result" class="table"><thead><tr><th>№</th><th>Наименование заказчика</th></tr></thead>
<tbody>
<tr><td>1-100</td><td>ГУ "Заказчик"</td><td>333340000006</td><td><a href="/x">ТОО "Пример"</a></td>
<td>{LISTED}</td><td></td><td>100-12-26</td><td>2026-12-01 00:00:00</td><td></td><td>2026-12-02 10:00:00</td></tr>
</tbody></table>
"""


def test_parse_search_and_records():
    assert parse_search(SEARCH_HIT, LISTED) == (1, f"https://old.goszakup.gov.kz/ru/registry/rnu/1/{LISTED}")
    assert parse_search(SEARCH_MISS, CLEAN) == (0, None)
    (rec,) = parse_records(RECORDS_PAGE)
    assert rec["customer"] == 'ГУ "Заказчик"' and rec["decision_date"] == "2026-12-01 00:00:00"
    assert rec["supplier_bin_iin"] == LISTED


def test_parse_search_rejects_unknown_page():
    with pytest.raises(RuntimeError, match="REQUIRES_EXTERNAL_SERVICE"):
        parse_search("<html>Технические работы</html>", LISTED)


def _install(monkeypatch, module, responder):
    client = _FakeClient(responder)
    monkeypatch.setattr(module, "kz_http_client", lambda **kwargs: client)
    return client


@pytest.mark.asyncio
async def test_goszakup_listed(monkeypatch):
    def respond(method, url, params):
        return _FakeResponse(RECORDS_PAGE if url.endswith(LISTED) else SEARCH_HIT)
    client = _install(monkeypatch, kz_goszakup, respond)
    (obs,) = await KzGoszakupRnuAdapter().execute({"value": LISTED})
    md = obs["metadata"]
    assert md["in_unreliable_suppliers_register"] is True and md["records"] == 1
    assert md["supplier_name"] == 'ТОО "Пример"' and md["entries"][0]["decision_number"] == "100-12-26"
    assert client.calls[0][2] == {"filter[biin]": LISTED}


@pytest.mark.asyncio
async def test_goszakup_not_listed_skips_records_page(monkeypatch):
    client = _install(monkeypatch, kz_goszakup, lambda method, url, params: _FakeResponse(SEARCH_MISS))
    (obs,) = await KzGoszakupRnuAdapter().execute({"value": CLEAN})
    assert obs["metadata"]["in_unreliable_suppliers_register"] is False
    assert len(client.calls) == 1


# --- КГД ------------------------------------------------------------------------------------------

UNRELIABLE = [{
    "iin": LISTED, "rnn": "000000000000", "name": "ТОО Пример", "directorFullName": "Директор Д.",
    "directorIin": "000000000000", "directorRnn": "000000000000",
    "taxpayerDataList": [{"unreliableTaxpayerDataCategory": "Бездействующие", "taxOrgCode": "6201",
                          "dataReportDate": "2026-10-01", "actType": "Акт обследования", "actNumber": "7",
                          "actCreateDate": "2026-09-20"}],
}]
LIQUIDATED = {"taxpayers": {"content": [{"ru": "ТОО Пример", "iinBin": LISTED, "beginDate": "2026-11-01",
                                         "type": "UL"}]}, "status": "200"}


@pytest.mark.asyncio
async def test_kgd_reports_categories_and_liquidation(monkeypatch):
    monkeypatch.setenv("KGD_PORTAL_TOKEN", "test-token")
    client = _install(monkeypatch, kz_kgd, lambda method, url, body: _FakeResponse(
        json_data=UNRELIABLE if method == "POST" else LIQUIDATED))
    (obs,) = await KzKgdRiskAdapter().execute({"value": LISTED})
    md = obs["metadata"]
    assert md["unreliable"] is True and md["unreliable_categories"] == ["Бездействующие"]
    assert md["in_liquidation"] is True and md["liquidation"]["begin_date"] == "2026-11-01"
    assert "000000000000" not in str(md)  # director ИИН/РНН are dropped
    assert all(call[3]["X-Portal-Token"] == "test-token" for call in client.calls)


@pytest.mark.asyncio
async def test_kgd_clean_taxpayer(monkeypatch):
    monkeypatch.setenv("KGD_PORTAL_TOKEN", "test-token")
    _install(monkeypatch, kz_kgd, lambda method, url, body: _FakeResponse(
        json_data=[] if method == "POST" else {"taxpayers": {"content": []}}))
    (obs,) = await KzKgdRiskAdapter().execute({"value": CLEAN})
    assert obs["metadata"]["unreliable"] is False and obs["metadata"]["in_liquidation"] is False


@pytest.mark.asyncio
async def test_kgd_rejected_token_is_credential_error(monkeypatch):
    monkeypatch.setenv("KGD_PORTAL_TOKEN", "bad")
    _install(monkeypatch, kz_kgd, lambda method, url, body: _FakeResponse(status_code=403))
    with pytest.raises(RuntimeError, match="REQUIRES_USER_CREDENTIAL"):
        await KzKgdRiskAdapter().execute({"value": LISTED})
