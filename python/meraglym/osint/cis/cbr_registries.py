import asyncio
import os
import re
import tempfile
import time
import zipfile
from decimal import Decimal, InvalidOperation
from typing import Any

from meraglym.osint import BaseAdapter, registry
from meraglym.osint._util import require_inn, ru_http_client, ru_service_error
from meraglym.osint._xlsx import xlsx_sheets

BASE_URL = "https://www.cbr.ru/vfs/finmarkets/files/supervision/"
# File -> what a record in it means. Current and removed organisations sit on
# separate sheets of the same file; the sheet a match came from is reported.
REGISTRIES = {
    "list_MFO": "реестр микрофинансовых организаций",
    "list_KPK_gov": "реестр кредитных потребительских кооперативов",
    "list_skpk": "реестр сельскохозяйственных кредитных потребительских кооперативов",
    "list_ZHNK": "реестр жилищных накопительных кооперативов",
    "list_PS": "реестр ломбардов",
    "list_brokers": "лицензии брокеров",
    "list_dealers": "лицензии дилеров",
    "list_depositaries": "лицензии депозитариев",
    "list_trust": "лицензии доверительных управляющих",
    "list_forex_dealers": "лицензии форекс-дилеров",
    "list_specdepositaries": "лицензии специализированных депозитариев",
    "list_ukso": "реестр управляющих компаний специализированных обществ",
    "List_is": "реестр инвестиционных советников",
    "list_unlicensing": "аннулированные лицензии профучастников рынка ценных бумаг",
}
CACHE_TTL_SECONDS = 24 * 3600
MAX_STALE_SECONDS = 7 * 24 * 3600
PARALLEL_DOWNLOADS = 4
DOWNLOAD_ATTEMPTS = 2
MAX_VALUE = 300

_INN_HEADER_RE = re.compile(r"^ИНН$|^Идентификационный номер налогоплательщика")
# Row numbers and the names of people acting for a cooperative are not kept.
_DROP_HEADER_RE = re.compile(r"^№|Ф\.?\s*И\.?\s*О")
# Sheets whose records are no longer active.
_REMOVED_RE = re.compile(r"исключ|аннулир|недейств|ликвид|реорган|canceled", re.IGNORECASE)
_ALL_REMOVED = {"list_unlicensing"}

# file -> {"loaded_at": float, "by_inn": {inn: [record, ...]}}
_cache: dict[str, dict[str, Any]] = {}


def _normalize_inn(text: str) -> str:
    """An INN stored as a number loses its leading zero (regions 01-09) and may gain ".0"
    or come in scientific notation ("7.700000001E9")."""
    text = text.strip()
    if re.fullmatch(r"\d+(?:\.\d+)?[eE][+-]?\d+", text):
        try:
            number = Decimal(text)
        except InvalidOperation:
            return text
        if number == number.to_integral_value() and 0 < number < Decimal(10) ** 12:
            text = str(int(number))
    text = text.removesuffix(".0")
    if re.fullmatch(r"\d{9}|\d{11}", text):
        return "0" + text
    return text


def parse_registry(path: str, name: str) -> dict[str, list[dict[str, Any]]]:
    """INN -> records of one registry file, reading every sheet.

    Raises ValueError for a file that is not a complete XLSX or has no INN column.
    """
    if not zipfile.is_zipfile(path):
        raise ValueError("not a complete XLSX file (download cut short?)")
    by_inn: dict[str, list[dict[str, Any]]] = {}
    headers: dict[str, dict[str, str]] = {}
    inn_cols: dict[str, str] = {}
    for sheet, row in xlsx_sheets(path):
        if sheet not in inn_cols:
            col = next((c for c, text in row.items() if _INN_HEADER_RE.search(text)), None)
            if col:
                inn_cols[sheet] = col
                headers[sheet] = {c: t for c, t in row.items() if t and c != col and not _DROP_HEADER_RE.search(t)}
            continue
        inn = _normalize_inn(row.get(inn_cols[sheet], ""))
        if not re.fullmatch(r"\d{10}|\d{12}", inn):
            continue
        fields = {title: row[c][:MAX_VALUE] for c, title in headers[sheet].items() if row.get(c)}
        removed = name in _ALL_REMOVED or bool(_REMOVED_RE.search(sheet))
        by_inn.setdefault(inn, []).append({"sheet": sheet, "removed": removed, "fields": fields})
    if not inn_cols:
        raise ValueError("no INN column (layout change?)")
    return by_inn


async def _download(client: Any, name: str, dest: str) -> None:
    r = await client.get(BASE_URL + name + ".xlsx")
    if r.status_code != 200:
        raise ValueError(f"HTTP {r.status_code}")
    with open(dest, "wb") as f:  # noqa: ASYNC230 - one small file, written once
        f.write(r.content)


async def _refresh(client: Any, name: str, sem: asyncio.Semaphore) -> dict[str, Any]:
    cached = _cache.get(name)
    if cached and time.monotonic() - cached["loaded_at"] < CACHE_TTL_SECONDS:
        return {"registry": name}
    error = "not loaded"
    fd, path = tempfile.mkstemp(prefix="cbr-", suffix=".xlsx")
    os.close(fd)
    try:
        for _ in range(DOWNLOAD_ATTEMPTS):
            try:
                async with sem:
                    await _download(client, name, path)
                by_inn = await asyncio.to_thread(parse_registry, path, name)
                _cache[name] = {"loaded_at": time.monotonic(), "by_inn": by_inn}
                return {"registry": name}
            except Exception as e:  # network error, cut-short file, layout change
                error = f"{type(e).__name__}: {str(e)[:200]}"
    finally:
        try:
            os.remove(path)
        except OSError:
            pass
    if cached and time.monotonic() - cached["loaded_at"] < MAX_STALE_SECONDS:
        return {"registry": name, "stale": True, "refresh_error": error}
    return {"registry": name, "unavailable": error}


class CbrLicenseRegistriesAdapter(BaseAdapter):
    """Bank of Russia registers of licensed and registered financial organisations, by INN.

    Covers microfinance organisations, credit and agricultural cooperatives,
    pawnshops, securities-market licences (brokers, dealers, depositaries, trust
    managers, forex dealers), special depositaries, investment advisers and the
    list of annulled securities-market licences. Every sheet is read, so an
    organisation removed from a register shows as removed, not as active.

    Files are cached in memory for 24 h. A file that cannot be refreshed is
    used from a copy up to 7 days old (``stale_registries``); one with no usable
    copy is listed in ``registries_unavailable``, so "not found" only covers
    the registries that were checked.
    """
    identifier = "cbr_license_registries"
    region = "RU"
    version = "1.0.0"

    async def execute(self, payload: dict[str, Any]) -> list[dict[str, Any]]:
        inn = require_inn(payload)
        sem = asyncio.Semaphore(PARALLEL_DOWNLOADS)
        async with ru_http_client(timeout=120.0) as client:
            statuses = await asyncio.gather(*(_refresh(client, name, sem) for name in REGISTRIES))
        checked = [s["registry"] for s in statuses if "unavailable" not in s]
        if not checked:
            raise ru_service_error("cbr.ru registers", RuntimeError(
                "; ".join(f"{s['registry']}: {s['unavailable']}" for s in statuses)))
        entries = [{"registry": name, "meaning": REGISTRIES[name], **record}
                   for name in checked for record in _cache[name]["by_inn"].get(inn, [])]
        return [{
            "entity_type": "Person" if len(inn) == 12 else "Company",
            "entity_value": inn,
            "metadata": {
                "source": "cbr.ru (реестры финансовых организаций)",
                "inn": inn,
                "found": bool(entries),
                "active_in": sorted({e["meaning"] for e in entries if not e["removed"]}),
                "removed_from": sorted({e["meaning"] for e in entries if e["removed"]}),
                "entries": entries,
                "registries_checked": len(checked),
                "registries_unavailable": {s["registry"]: s["unavailable"] for s in statuses if "unavailable" in s},
                "stale_registries": sorted(s["registry"] for s in statuses if s.get("stale")),
                "note": "Banks and insurers are not in these files.",
            },
            "confidence": 0.95,
            "reliability": 0.95,
        }]


registry.register(CbrLicenseRegistriesAdapter)
