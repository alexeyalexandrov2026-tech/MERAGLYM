"""kz_goszakup_rnu and kz_kgd_risk on synthetic inputs (no network). The БИН values are made up but checksum-valid."""
import io
import pathlib
import sqlite3
import types
import zipfile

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

HEADER = ["№", "ИИН/БИН", "РНН", "Наименование налогоплательщика", "ФИО налогоплательщика", "ФИО руководителя",
          "ИИН руководителя", "РНН руководителя", "Номер решения суда", "Дата решения суда"]


def _xlsx(rows):
    """Minimal XLSX with inline strings, laid out like КГД's exports: title, header, data, footnote."""
    def cell(col, text):
        return f'<c r="{col}" t="inlineStr"><is><t>{text}</t></is></c>'
    body = []
    for i, row in enumerate([["Список"], HEADER, *rows, ["* сноска"]], start=1):
        body.append(f'<row r="{i}">' + "".join(cell(chr(65 + j) + str(i), v) for j, v in enumerate(row)) + "</row>")
    sheet = ('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'
             + "".join(body) + "</sheetData></worksheet>")
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("xl/worksheets/sheet1.xml", sheet)
    return buf.getvalue()


BANKRUPT_ROW = ["1", LISTED, "000000000000", "ТОО Пример", "", "Директор Д.", "000000000001", "000000000002",
                "2-1/2026", "01.10.2026"]


@pytest.fixture
def kgd(monkeypatch, tmp_path):
    """Isolated cache, no minimum sizes, and a fake КГД that serves one XLSX per list type."""
    monkeypatch.setenv("KZ_KGD_CACHE_DIR", str(tmp_path))
    monkeypatch.delenv("KGD_PORTAL_TOKEN", raising=False)
    monkeypatch.setattr(kz_kgd, "MIN_ROWS", {})
    files = {t: _xlsx([]) for t in kz_kgd.LISTS}
    files["BANKRUPT"] = _xlsx([BANKRUPT_ROW])
    downloads = []

    async def download(client, host, list_type, dest):
        downloads.append(list_type)
        data = files[list_type]
        if isinstance(data, Exception):
            raise data
        pathlib.Path(dest).write_bytes(data)
    monkeypatch.setattr(kz_kgd, "_download", download)
    _install(monkeypatch, kz_kgd, lambda method, url, params: _FakeResponse(json_data=LIQUIDATED))
    return types.SimpleNamespace(files=files, downloads=downloads)


LIQUIDATED = {"taxpayers": {"content": [{"ru": "ТОО Пример", "iinBin": LISTED, "beginDate": "2026-11-01",
                                         "type": "UL"}]}, "status": "200"}


def test_parse_list_keeps_only_safe_columns(tmp_path):
    path = tmp_path / "l.xlsx"
    path.write_bytes(_xlsx([BANKRUPT_ROW, ["2", "not-a-code"]]))
    ((code, data),) = kz_kgd.parse_list(str(path), "BANKRUPT")
    assert code == LISTED
    assert data == {"Наименование налогоплательщика": "ТОО Пример", "ФИО руководителя": "Директор Д.",
                    "Номер решения суда": "2-1/2026", "Дата решения суда": "01.10.2026"}


@pytest.mark.parametrize("content,error", [
    (b"PK\x03\x04 cut short", "not a complete XLSX"),
    (None, "no ИИН/БИН header"),
])
def test_parse_list_rejects_broken_exports(tmp_path, content, error):
    path = tmp_path / "l.xlsx"
    if content is None:
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as z:
            z.writestr("xl/worksheets/sheet1.xml", '<worksheet xmlns="http://schemas.openxmlformats.org/'
                       'spreadsheetml/2006/main"><sheetData></sheetData></worksheet>')
        content = buf.getvalue()
    path.write_bytes(content)
    with pytest.raises(ValueError, match=error):
        kz_kgd.parse_list(str(path), "BANKRUPT")


def test_parse_list_enforces_minimum_size(tmp_path):
    path = tmp_path / "l.xlsx"
    path.write_bytes(_xlsx([BANKRUPT_ROW]))
    with pytest.raises(ValueError, match="expected at least"):
        kz_kgd.parse_list(str(path), "INACTIVE")


@pytest.mark.asyncio
async def test_kgd_lists_without_token(kgd):
    (obs,) = await KzKgdRiskAdapter().execute({"value": LISTED})
    md = obs["metadata"]
    assert md["listed"] is True and md["lists_found"] == ["признан банкротом"]
    assert md["entries"][0]["Номер решения суда"] == "2-1/2026" and md["name"] == "ТОО Пример"
    assert set(md["lists_checked"]) == set(kz_kgd.LISTS) and md["lists_unavailable"] == {}
    assert md["liquidation_checked"] is False and md["in_liquidation"] is None
    assert "000000000001" not in str(md) and "000000000002" not in str(md)  # director ИИН, РНН dropped


@pytest.mark.asyncio
async def test_kgd_uses_cache_within_a_day(kgd):
    await KzKgdRiskAdapter().execute({"value": LISTED})
    first = len(kgd.downloads)
    (obs,) = await KzKgdRiskAdapter().execute({"value": CLEAN})
    assert len(kgd.downloads) == first and obs["metadata"]["listed"] is False


@pytest.mark.asyncio
async def test_kgd_cut_short_download_is_retried_then_reported(kgd):
    kgd.files["INACTIVE"] = b"PK\x03\x04 cut short"
    (obs,) = await KzKgdRiskAdapter().execute({"value": LISTED})
    md = obs["metadata"]
    assert kgd.downloads.count("INACTIVE") == kz_kgd.DOWNLOAD_ATTEMPTS
    assert "INACTIVE" in md["lists_unavailable"] and "INACTIVE" not in md["lists_checked"]
    assert md["listed"] is True


@pytest.mark.asyncio
async def test_kgd_falls_back_to_stale_cache(kgd, tmp_path):
    await KzKgdRiskAdapter().execute({"value": LISTED})
    with sqlite3.connect(tmp_path / "lists.sqlite") as conn:
        conn.execute("UPDATE lists SET loaded_at = loaded_at - ?", (kz_kgd.REFRESH_SECONDS + 60,))
    conn.close()
    kgd.files["BANKRUPT"] = OSError("КГД down")
    (obs,) = await KzKgdRiskAdapter().execute({"value": LISTED})
    md = obs["metadata"]
    assert "BANKRUPT" in md["stale_lists"] and md["listed"] is True


@pytest.mark.asyncio
async def test_kgd_no_list_at_all_is_service_error(kgd):
    for t in kz_kgd.LISTS:
        kgd.files[t] = OSError("КГД down")
    with pytest.raises(RuntimeError, match="REQUIRES_EXTERNAL_SERVICE"):
        await KzKgdRiskAdapter().execute({"value": LISTED})


@pytest.mark.asyncio
async def test_kgd_liquidation_with_token(kgd, monkeypatch):
    monkeypatch.setenv("KGD_PORTAL_TOKEN", "test-token")
    (obs,) = await KzKgdRiskAdapter().execute({"value": LISTED})
    md = obs["metadata"]
    assert md["liquidation_checked"] is True and md["in_liquidation"] is True
    assert md["liquidation"]["begin_date"] == "2026-11-01"


@pytest.mark.asyncio
async def test_kgd_rejected_token_is_credential_error(kgd, monkeypatch):
    monkeypatch.setenv("KGD_PORTAL_TOKEN", "bad")
    _install(monkeypatch, kz_kgd, lambda method, url, params: _FakeResponse(status_code=403))
    with pytest.raises(RuntimeError, match="REQUIRES_USER_CREDENTIAL"):
        await KzKgdRiskAdapter().execute({"value": LISTED})


def test_entity_type_follows_bin_or_iin():
    from meraglym.osint.cis._kz import kz_entity_type
    assert kz_entity_type(LISTED) == "Company" and kz_entity_type("900101300017") == "Person"


@pytest.mark.asyncio
async def test_kgd_individual_is_person(kgd):
    (obs,) = await KzKgdRiskAdapter().execute({"value": "900101300017"})
    assert obs["entity_type"] == "Person"


@pytest.mark.asyncio
async def test_kgd_unexpected_liquidation_response_is_service_error(kgd, monkeypatch):
    monkeypatch.setenv("KGD_PORTAL_TOKEN", "test-token")
    _install(monkeypatch, kz_kgd, lambda method, url, params: _FakeResponse(json_data={"error": "upstream"}))
    with pytest.raises(RuntimeError, match="REQUIRES_EXTERNAL_SERVICE"):
        await KzKgdRiskAdapter().execute({"value": LISTED})
