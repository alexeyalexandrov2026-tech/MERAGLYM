"""cbr_license_registries on synthetic XLSX files (no network). The INNs are made up."""
import io
import pathlib
import re
import types
import zipfile

import pytest

from meraglym.osint.cis import cbr_registries
from meraglym.osint.cis.cbr_registries import (
    CbrLicenseRegistriesAdapter,
    parse_registry,
)

COMPANY = "7700000001"
PERSON = "770000000012"
LEADING_ZERO = "0274000001"
HEADER = ["№ п/п", "Полное наименование", "ИНН", "ОГРН", "ФИО руководителя"]


def _sheet_xml(rows):
    def cell(ref, text):
        return f'<c r="{ref}" t="inlineStr"><is><t>{text}</t></is></c>'
    body = []
    for i, row in enumerate([["Реестр"], HEADER, *rows, ["* сноска"]], start=1):
        body.append(f'<row r="{i}">' + "".join(cell(chr(65 + j) + str(i), v) for j, v in enumerate(row)) + "</row>")
    return ('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'
            + "".join(body) + "</sheetData></worksheet>")


def _xlsx(sheets):
    """XLSX with one worksheet per (name, rows) pair, laid out like the cbr.ru exports."""
    ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
    rel_ns = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
    workbook = (f"<workbook {ns} {rel_ns}><sheets>"
                + "".join(f'<sheet name="{name}" sheetId="{i}" r:id="rId{i}"/>'
                          for i, (name, _) in enumerate(sheets, start=1))
                + "</sheets></workbook>")
    rels = ('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            + "".join(f'<Relationship Id="rId{i}" Target="worksheets/sheet{i}.xml"/>'
                      for i in range(1, len(sheets) + 1))
            + "</Relationships>")
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("xl/workbook.xml", workbook)
        z.writestr("xl/_rels/workbook.xml.rels", rels)
        for i, (_, rows) in enumerate(sheets, start=1):
            z.writestr(f"xl/worksheets/sheet{i}.xml", _sheet_xml(rows))
    return buf.getvalue()


def _row(inn, name="ООО Пример"):
    return ["1", name, inn, "1027700000000", "Иванов И. И."]


EMPTY = _xlsx([("Реестр", [])])


# --- parse_registry ------------------------------------------------------------------------------

def test_parse_registry_reads_every_sheet(tmp_path):
    path = tmp_path / "r.xlsx"
    path.write_bytes(_xlsx([
        ("Действующие", [_row(COMPANY, "А" * 400), _row("not-an-inn"), _row("12345")]),
        ("Исключенные из реестра", [_row(COMPANY)]),
    ]))
    by_inn = parse_registry(str(path), "list_MFO")
    assert list(by_inn) == [COMPANY]
    active, removed = by_inn[COMPANY]
    assert active["sheet"] == "Действующие" and active["removed"] is False
    assert removed["sheet"] == "Исключенные из реестра" and removed["removed"] is True
    assert set(active["fields"]) == {"Полное наименование", "ОГРН"}  # №, ИНН and ФИО not kept
    assert len(active["fields"]["Полное наименование"]) == cbr_registries.MAX_VALUE
    assert "Иванов" not in str(by_inn)


def test_parse_registry_annulled_list_is_all_removed(tmp_path):
    path = tmp_path / "r.xlsx"
    path.write_bytes(_xlsx([("Лицензии", [_row(COMPANY)])]))
    ((record,),) = parse_registry(str(path), "list_unlicensing").values()
    assert record["removed"] is True


@pytest.mark.parametrize("stored", ["274000001", "274000001.0", LEADING_ZERO])
def test_parse_registry_restores_leading_zero(tmp_path, stored):
    path = tmp_path / "r.xlsx"
    path.write_bytes(_xlsx([("Реестр", [_row(stored)])]))
    assert list(parse_registry(str(path), "list_MFO")) == [LEADING_ZERO]


@pytest.mark.parametrize(
    ("stored", "expected"),
    [
        ("7.700000001E9", COMPANY),
        ("7.700000001e+9", COMPANY),
        ("7.70000000012E11", PERSON),
        ("2.74000001E8", LEADING_ZERO),
    ],
)
def test_parse_registry_reads_scientific_notation(tmp_path, stored, expected):
    path = tmp_path / "r.xlsx"
    path.write_bytes(_xlsx([("Реестр", [_row(stored)])]))
    assert list(parse_registry(str(path), "list_MFO")) == [expected]


@pytest.mark.parametrize("stored", ["7.7000000015E9", "1E13"])
def test_parse_registry_skips_non_integral_or_too_long(tmp_path, stored):
    path = tmp_path / "r.xlsx"
    path.write_bytes(_xlsx([("Реестр", [_row(stored)])]))
    assert parse_registry(str(path), "list_MFO") == {}


def test_parse_registry_rejects_cut_short_file(tmp_path):
    path = tmp_path / "r.xlsx"
    path.write_bytes(b"PK\x03\x04 cut short")
    with pytest.raises(ValueError, match="not a complete XLSX"):
        parse_registry(str(path), "list_MFO")


def test_parse_registry_rejects_file_without_inn_column(tmp_path, monkeypatch):
    monkeypatch.setattr(cbr_registries, "_INN_HEADER_RE", re.compile(r"^no such header$"))
    path = tmp_path / "r.xlsx"
    path.write_bytes(_xlsx([("Реестр", [_row(COMPANY)])]))
    with pytest.raises(ValueError, match="no INN column"):
        parse_registry(str(path), "list_MFO")


# --- adapter -------------------------------------------------------------------------------------

class _FakeClient:
    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False


@pytest.fixture
def cbr(monkeypatch):
    """Empty cache and a fake cbr.ru serving one XLSX (or an exception) per registry file."""
    monkeypatch.delenv("RU_PROXY_URL", raising=False)
    monkeypatch.setattr(cbr_registries, "_cache", {})
    monkeypatch.setattr(cbr_registries, "ru_http_client", lambda **kwargs: _FakeClient())
    files = {name: EMPTY for name in cbr_registries.REGISTRIES}
    files["list_MFO"] = _xlsx([("Действующие", [_row(COMPANY)]), ("Исключенные", [])])
    files["list_PS"] = _xlsx([("Действующие", []), ("Исключенные", [_row(COMPANY)])])
    files["list_brokers"] = _xlsx([("Лицензии", [_row(PERSON, "ИП Пример")])])
    downloads = []

    async def download(client, name, dest):
        downloads.append(name)
        data = files[name]
        if isinstance(data, Exception):
            raise data
        pathlib.Path(dest).write_bytes(data)
    monkeypatch.setattr(cbr_registries, "_download", download)
    return types.SimpleNamespace(files=files, downloads=downloads)


@pytest.mark.asyncio
async def test_active_and_removed_entries(cbr):
    (obs,) = await CbrLicenseRegistriesAdapter().execute({"value": COMPANY})
    md = obs["metadata"]
    assert obs["entity_type"] == "Company" and obs["entity_value"] == COMPANY
    assert md["found"] is True
    assert md["active_in"] == [cbr_registries.REGISTRIES["list_MFO"]]
    assert md["removed_from"] == [cbr_registries.REGISTRIES["list_PS"]]
    assert md["registries_checked"] == len(cbr_registries.REGISTRIES)
    assert md["registries_unavailable"] == {} and md["stale_registries"] == []


@pytest.mark.asyncio
async def test_twelve_digit_inn_is_person(cbr):
    (obs,) = await CbrLicenseRegistriesAdapter().execute({"value": PERSON})
    assert obs["entity_type"] == "Person"
    assert obs["metadata"]["active_in"] == [cbr_registries.REGISTRIES["list_brokers"]]


@pytest.mark.asyncio
async def test_not_found(cbr):
    (obs,) = await CbrLicenseRegistriesAdapter().execute({"value": "7700000099"})
    md = obs["metadata"]
    assert md["found"] is False and md["entries"] == [] and md["active_in"] == []


@pytest.mark.asyncio
async def test_cache_is_used_within_a_day(cbr):
    await CbrLicenseRegistriesAdapter().execute({"value": COMPANY})
    first = len(cbr.downloads)
    await CbrLicenseRegistriesAdapter().execute({"value": PERSON})
    assert first == len(cbr_registries.REGISTRIES) and len(cbr.downloads) == first


@pytest.mark.asyncio
async def test_cut_short_download_is_retried_then_reported(cbr):
    cbr.files["list_PS"] = b"PK\x03\x04 cut short"
    (obs,) = await CbrLicenseRegistriesAdapter().execute({"value": COMPANY})
    md = obs["metadata"]
    assert cbr.downloads.count("list_PS") == cbr_registries.DOWNLOAD_ATTEMPTS
    assert "not a complete XLSX" in md["registries_unavailable"]["list_PS"]
    assert md["registries_checked"] == len(cbr_registries.REGISTRIES) - 1
    assert md["removed_from"] == [] and md["active_in"] == [cbr_registries.REGISTRIES["list_MFO"]]


@pytest.mark.asyncio
async def test_stale_copy_is_used_when_refresh_fails(cbr):
    await CbrLicenseRegistriesAdapter().execute({"value": COMPANY})
    cbr_registries._cache["list_MFO"]["loaded_at"] -= cbr_registries.CACHE_TTL_SECONDS + 60
    cbr.files["list_MFO"] = OSError("cbr.ru down")
    (obs,) = await CbrLicenseRegistriesAdapter().execute({"value": COMPANY})
    md = obs["metadata"]
    assert md["stale_registries"] == ["list_MFO"]
    assert md["active_in"] == [cbr_registries.REGISTRIES["list_MFO"]]


@pytest.mark.asyncio
async def test_copy_older_than_a_week_is_not_used(cbr):
    await CbrLicenseRegistriesAdapter().execute({"value": COMPANY})
    cbr_registries._cache["list_MFO"]["loaded_at"] -= cbr_registries.MAX_STALE_SECONDS + 60
    cbr.files["list_MFO"] = OSError("cbr.ru down")
    (obs,) = await CbrLicenseRegistriesAdapter().execute({"value": COMPANY})
    md = obs["metadata"]
    assert "list_MFO" in md["registries_unavailable"] and md["active_in"] == []


@pytest.mark.asyncio
async def test_no_registry_at_all_is_geo_blocked_without_proxy(cbr):
    for name in cbr_registries.REGISTRIES:
        cbr.files[name] = OSError("cbr.ru down")
    with pytest.raises(RuntimeError, match="GEO_BLOCKED"):
        await CbrLicenseRegistriesAdapter().execute({"value": COMPANY})


@pytest.mark.asyncio
@pytest.mark.parametrize("value", ["", "12345", "77000000AB", "77000000011"])
async def test_invalid_inn_fails_before_network(cbr, value):
    with pytest.raises(ValueError, match="INVALID_INPUT"):
        await CbrLicenseRegistriesAdapter().execute({"value": value})
    assert cbr.downloads == []
