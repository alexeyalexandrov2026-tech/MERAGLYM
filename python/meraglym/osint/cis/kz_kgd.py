"""Kazakhstan State Revenue Committee (КГД) lists of unreliable taxpayers, looked up by БИН/ИИН.

КГД publishes each list as a nationwide XLSX export without a token. The worker
downloads them, keeps them in a small SQLite cache and searches the cache, so a
lookup costs one query once the lists are loaded.
"""
import asyncio
import json
import os
import re
import sqlite3
import tempfile
import time
import xml.etree.ElementTree as ET
import zipfile
from collections.abc import Iterator
from contextlib import closing
from datetime import UTC, datetime
from typing import Any

from meraglym.osint import BaseAdapter, registry
from meraglym.osint._util import credential_error, service_error
from meraglym.osint.cis._kz import kz_entity_type, kz_http_client, require_bin_iin

DEFAULT_HOST = "https://kgd.gov.kz"  # moved from portal.kgd.gov.kz in Nov 2026
EXPORT_PATH = "/services/isnaportal/open-api/taxpayer-data/export/excel"
LIQUIDATED_PATH = "/services/isnaportalsync/public/find-liquidated-taxpayer"
NATIONWIDE_ORG = "0101"  # КГД МФ РК: the whole country rather than one region

# КГД list type -> what being on it means.
LISTS = {
    "PSEUDO_ENTERPRISE": "признан лжепредприятием",
    "INACTIVE": "признан бездействующим",
    "BANKRUPT": "признан банкротом",
    "REGISTRATION_INVALID": "регистрация признана недействительной",
    "REREGISTRATION_INVALID": "перерегистрация признана недействительной",
}
# A complete export of these lists is never this small; a smaller one is a failed export.
MIN_ROWS = {"INACTIVE": 10_000, "REGISTRATION_INVALID": 1_000}
REFRESH_SECONDS = 24 * 3600
MAX_STALE_SECONDS = 7 * 24 * 3600
DOWNLOAD_ATTEMPTS = 2
PARALLEL_DOWNLOADS = 3

ID_HEADERS = ("ИИН/БИН", "БИН/ИИН")
# Other people's identifiers (the director's ИИН, any РНН) and the row number are not kept.
_DROP_HEADER_RE = re.compile(r"РНН|ИИН|^№$")
_NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"


def _norm(text: str | None) -> str:
    return re.sub(r"\s+", " ", text or "").strip()


def _xlsx_rows(path: str) -> Iterator[dict[str, str]]:
    """Rows of the first sheet as {column letter: text}, streamed."""
    with zipfile.ZipFile(path) as z:
        names = z.namelist()
        shared: list[str] = []
        if "xl/sharedStrings.xml" in names:
            for _, el in ET.iterparse(z.open("xl/sharedStrings.xml")):
                if el.tag == _NS + "si":
                    shared.append("".join(t.text or "" for t in el.iter(_NS + "t")))
                    el.clear()
        sheet = min(n for n in names if n.startswith("xl/worksheets/sheet"))
        for _, el in ET.iterparse(z.open(sheet)):
            if el.tag != _NS + "row":
                continue
            row = {}
            for cell in el.iter(_NS + "c"):
                value, inline = cell.find(_NS + "v"), cell.find(_NS + "is")
                if inline is not None:
                    text = "".join(t.text or "" for t in inline.iter(_NS + "t"))
                elif value is not None and cell.get("t") == "s":
                    text = shared[int(value.text)]
                else:
                    text = value.text if value is not None else ""
                row[re.match(r"[A-Z]+", cell.get("r", "A")).group(0)] = _norm(text)
            el.clear()
            yield row


def parse_list(path: str, list_type: str) -> list[tuple[str, dict[str, str]]]:
    """(БИН/ИИН, kept columns) for every data row of one КГД export.

    Raises ValueError when the file is not a complete export: not a zip (КГД
    sometimes cuts the download short), no header row, or fewer rows than
    such a list ever has.
    """
    if not zipfile.is_zipfile(path):
        raise ValueError("not a complete XLSX file (download cut short?)")
    header: dict[str, str] | None = None
    id_col = None
    rows = []
    with closing(_xlsx_rows(path)) as sheet_rows:  # closes the zip even when parsing stops early
        for row in sheet_rows:
            if header is None:
                id_col = next((col for col, text in row.items() if text in ID_HEADERS), None)
                if id_col:
                    header = {col: text for col, text in row.items() if text and not _DROP_HEADER_RE.search(text)}
                continue
            code = row.get(id_col, "")
            if re.fullmatch(r"\d{12}", code):
                rows.append((code, {header[col]: row.get(col, "") for col in header if row.get(col)}))
    if header is None:
        raise ValueError("no ИИН/БИН header row (layout change?)")
    if len(rows) < MIN_ROWS.get(list_type, 0):
        raise ValueError(f"only {len(rows)} rows (expected at least {MIN_ROWS[list_type]})")
    return rows


def _db_path() -> str:
    base = os.environ.get("KZ_KGD_CACHE_DIR") or os.path.join(tempfile.gettempdir(), "meraglym-kgd")
    os.makedirs(base, exist_ok=True)
    return os.path.join(base, "lists.sqlite")


def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(_db_path(), timeout=60)
    conn.execute("CREATE TABLE IF NOT EXISTS lists (type TEXT PRIMARY KEY, loaded_at REAL, rows INTEGER)")
    conn.execute("CREATE TABLE IF NOT EXISTS entries (type TEXT, code TEXT, data TEXT)")
    conn.execute("CREATE INDEX IF NOT EXISTS entries_code ON entries (code)")
    return conn


def _list_meta(list_type: str) -> tuple[float, int] | None:
    with closing(_connect()) as conn:
        return conn.execute("SELECT loaded_at, rows FROM lists WHERE type = ?", (list_type,)).fetchone()


def _store(list_type: str, rows: list[tuple[str, dict[str, str]]]) -> None:
    with closing(_connect()) as conn, conn:  # one transaction: readers see the old list or the new one
        conn.execute("DELETE FROM entries WHERE type = ?", (list_type,))
        conn.executemany("INSERT INTO entries (type, code, data) VALUES (?, ?, ?)",
                         ((list_type, code, json.dumps(data, ensure_ascii=False)) for code, data in rows))
        conn.execute("INSERT OR REPLACE INTO lists (type, loaded_at, rows) VALUES (?, ?, ?)",
                     (list_type, time.time(), len(rows)))


def _lookup(code: str) -> list[tuple[str, dict[str, str]]]:
    with closing(_connect()) as conn:
        return [(t, json.loads(d)) for t, d in
                conn.execute("SELECT type, data FROM entries WHERE code = ? ORDER BY type", (code,))]


async def _download(client: Any, host: str, list_type: str, dest: str) -> None:
    params = {"language": "rus", "type": list_type, "taxOrgCode": NATIONWIDE_ORG}
    async with client.stream("GET", host + EXPORT_PATH, params=params) as r:
        if r.status_code != 200:
            raise ValueError(f"HTTP {r.status_code}")
        with open(dest, "wb") as f:  # noqa: ASYNC230 - chunks are written as they arrive
            async for chunk in r.aiter_bytes():
                f.write(chunk)


async def _refresh(client: Any, host: str, list_type: str, sem: asyncio.Semaphore) -> dict[str, Any]:
    """Make sure the cache holds the list; report how fresh it is or why it is missing."""
    meta = await asyncio.to_thread(_list_meta, list_type)
    if meta and time.time() - meta[0] < REFRESH_SECONDS:
        return {"type": list_type, "loaded_at": meta[0]}
    error = "not loaded"
    fd, path = tempfile.mkstemp(prefix="kgd-", suffix=".xlsx")
    os.close(fd)
    try:
        for _ in range(DOWNLOAD_ATTEMPTS):
            try:
                async with sem:
                    await _download(client, host, list_type, path)
                rows = await asyncio.to_thread(parse_list, path, list_type)
                await asyncio.to_thread(_store, list_type, rows)
                return {"type": list_type, "loaded_at": time.time()}
            except Exception as e:  # network error, cut-short file, layout change
                error = f"{type(e).__name__}: {str(e)[:200]}"
    finally:
        try:
            os.remove(path)
        except OSError:
            pass
    if meta and time.time() - meta[0] < MAX_STALE_SECONDS:
        return {"type": list_type, "loaded_at": meta[0], "stale": True, "refresh_error": error}
    return {"type": list_type, "unavailable": error}


async def _liquidation(client: Any, host: str, token: str, code: str) -> dict[str, Any] | None:
    r = await client.get(host + LIQUIDATED_PATH, headers={"X-Portal-Token": token, "Accept": "application/json"},
                         params={"taxpayerCode": code, "page": 0, "pageSize": 10})
    # КГД documents 403 as "not authorised" and 404 as "access to the service denied".
    if r.status_code in (401, 403, 404):
        raise credential_error(f"КГД rejected KGD_PORTAL_TOKEN (HTTP {r.status_code}).")
    if r.status_code != 200:
        raise service_error(f"КГД liquidation search returned HTTP {r.status_code}.")
    try:
        data = r.json()
    except ValueError:
        raise service_error("КГД liquidation search did not return JSON.")
    taxpayers = data.get("taxpayers") if isinstance(data, dict) else None
    content = taxpayers.get("content") if isinstance(taxpayers, dict) else None
    if not isinstance(content, list):
        # An error envelope must not read as "not in liquidation".
        raise service_error("КГД liquidation search returned an unexpected response shape.")
    for row in content:
        if isinstance(row, dict) and str(row.get("iinBin") or "") == code:
            return {"name": row.get("ru"), "begin_date": row.get("beginDate"), "taxpayer_type": row.get("type")}
    return None


def _iso(ts: float) -> str:
    return datetime.fromtimestamp(ts, UTC).isoformat(timespec="minutes")


class KzKgdRiskAdapter(BaseAdapter):
    """КГД lists by БИН/ИИН: false enterprises, inactive, bankrupt, (re)registration declared invalid.

    The lists are КГД's free nationwide exports, cached for 24 h in SQLite
    (KZ_KGD_CACHE_DIR, default the system temp dir); the first job downloads
    them (a few minutes). A list that cannot be refreshed is used from a cache
    up to 7 days old and marked stale; a list with no usable copy is reported
    as unavailable, so "not listed" only covers the lists that were checked.

    The liquidation stage needs КГД's API token (KGD_PORTAL_TOKEN, issued on
    request); without it the liquidation check is skipped and says so.
    Directors' ИИН and all РНН are not kept.
    """
    identifier = "kz_kgd_risk"
    region = "KZ"
    version = "2.0.0"

    async def execute(self, payload: dict[str, Any]) -> list[dict[str, Any]]:
        code = require_bin_iin(payload)
        host = (os.environ.get("KGD_PORTAL_HOST") or DEFAULT_HOST).rstrip("/")
        token = os.environ.get("KGD_PORTAL_TOKEN")
        sem = asyncio.Semaphore(PARALLEL_DOWNLOADS)
        liquidation = None
        async with kz_http_client(timeout=600.0) as client:
            statuses = await asyncio.gather(*(_refresh(client, host, t, sem) for t in LISTS))
            if token:
                try:
                    liquidation = await _liquidation(client, host, token, code)
                except RuntimeError:
                    raise
                except Exception as e:
                    raise service_error(f"КГД liquidation search unreachable ({type(e).__name__}: {str(e)[:200]})")
        checked = [s for s in statuses if "unavailable" not in s]
        if not checked:
            raise service_error("no КГД list could be loaded: "
                                + "; ".join(f"{s['type']}: {s['unavailable']}" for s in statuses))
        hits = await asyncio.to_thread(_lookup, code)
        checked_types = {s["type"] for s in checked}
        entries = [{"list": t, "meaning": LISTS[t], **data} for t, data in hits if t in checked_types]
        name = next((e.get("Наименование налогоплательщика") or e.get("ФИО налогоплательщика")
                     for e in entries), None)
        return [{
            "entity_type": kz_entity_type(code),
            "entity_value": code,
            "metadata": {
                "source": "kgd.gov.kz (списки неблагонадежных налогоплательщиков)",
                "bin_iin": code,
                "name": name or (liquidation or {}).get("name"),
                "listed": bool(entries),
                "lists_found": sorted({e["meaning"] for e in entries}),
                "entries": entries,
                "lists_checked": sorted(checked_types),
                "lists_unavailable": {s["type"]: s["unavailable"] for s in statuses if "unavailable" in s},
                "stale_lists": sorted(s["type"] for s in checked if s.get("stale")),
                "data_as_of": _iso(min(s["loaded_at"] for s in checked)),
                "liquidation_checked": bool(token),
                "in_liquidation": (liquidation is not None) if token else None,
                "liquidation": liquidation,
            },
            "confidence": 0.95,
            "reliability": 0.95,
        }]


registry.register(KzKgdRiskAdapter)
