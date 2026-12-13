import asyncio
import json
import re
import time
from typing import Any

from meraglym.osint import BaseAdapter, registry
from meraglym.osint._util import (
    require_inn,
    ru_http_client,
    ru_service_error,
    service_error,
)

LIST_URL = "https://www.cbr.ru/inside/warning-list/black-list-json"
DETAIL_URL = "https://www.cbr.ru/inside/warning-list/detail/?id={}"
CACHE_TTL_SECONDS = 12 * 3600
# The full list has ~28k records, ~3k of them with an INN. A much smaller answer is a
# truncated or error response, and "not listed" from it would be wrong.
MIN_RECORDS = 10_000
MIN_WITH_INN = 1_500
# The Bank of Russia marks records where a scheme impersonates a legitimate company.
CLONE_MARK = "использует данные легального участника"

_cache: dict[str, Any] = {"loaded_at": 0.0, "by_inn": None, "total": 0}


def _index(rows: list[Any]) -> dict[str, list[dict[str, Any]]]:
    by_inn: dict[str, list[dict[str, Any]]] = {}
    for row in rows:
        if isinstance(row, dict):
            inn = str(row.get("INN") or "").strip()
            if inn:
                by_inn.setdefault(inn, []).append(row)
    return by_inn


async def _load_list() -> tuple[dict[str, list[dict[str, Any]]], int]:
    if _cache["by_inn"] is not None and time.monotonic() - _cache["loaded_at"] < CACHE_TTL_SECONDS:
        return _cache["by_inn"], _cache["total"]
    try:
        async with ru_http_client(timeout=120.0) as client:
            r = await client.get(LIST_URL)
            r.raise_for_status()
            body = r.content
    except Exception as e:
        raise ru_service_error("cbr.ru warning list", e)
    try:
        data = await asyncio.to_thread(json.loads, body)
    except ValueError:
        raise service_error("cbr.ru warning list did not return JSON.")
    rows = data.get("RC") if isinstance(data, dict) else None
    if not isinstance(rows, list):
        raise service_error("cbr.ru warning list has an unexpected shape (no 'RC' list).")
    by_inn = _index(rows)
    with_inn = sum(len(v) for v in by_inn.values())
    if len(rows) < MIN_RECORDS or with_inn < MIN_WITH_INN:
        raise service_error(f"cbr.ru warning list looks truncated ({len(rows)} records, {with_inn} with INN).")
    _cache.update(loaded_at=time.monotonic(), by_inn=by_inn, total=len(rows))
    return by_inn, len(rows)


def _signs(sign: Any) -> list[str]:
    # Several signs are joined as 'Признаки "финансовой пирамиды", Признаки нелегального кредитора'.
    return [s.strip() for s in re.split(r",\s*(?=Признак)", str(sign or "")) if s.strip()]


class CbrWarningListAdapter(BaseAdapter):
    """Bank of Russia warning list: companies with identified signs of illegal activity.

    The list (cbr.ru/inside/warning-list) names companies, sole traders and web
    projects in which the Bank of Russia found signs of a financial pyramid, illegal
    lending or illegal securities business. It is a regulator's finding, not a court
    ruling, and the metadata words it that way.

    Only about one record in nine carries an INN (most are web projects), so "not
    listed" means only that no record with this INN exists. A record marked as using
    a legitimate company's data is an impersonation of that company: it is returned
    with ``impersonation: true`` and low confidence, since it is not a finding
    against the INN's owner.
    """
    identifier = "cbr_warning_list"
    region = "RU"
    version = "1.0.0"

    async def execute(self, payload: dict[str, Any]) -> list[dict[str, Any]]:
        inn = require_inn(payload)
        by_inn, total = await _load_list()
        rows = sorted(by_inn.get(inn, []), key=lambda r: str(r.get("DT") or ""), reverse=True)
        entity_type = "Person" if len(inn) == 12 else "Company"
        own = [r for r in rows if CLONE_MARK not in str(r.get("Comment") or "").lower()]
        obs = [{
            "entity_type": entity_type,
            "entity_value": inn,
            "metadata": {
                "source": "cbr.ru/inside/warning-list",
                "inn": inn,
                "listed": bool(own),
                "records": len(rows),
                "impersonation_records": len(rows) - len(own),
                "list_size": total,
                "note": "Only records with an INN can match; most of the list are web projects without one.",
            },
            "confidence": 0.95,
            "reliability": 0.95,
        }]
        for row in rows:
            impersonation = row not in own
            record_id = row.get("Id")
            obs.append({
                "entity_type": entity_type,
                "entity_value": f"{str(row.get('Name') or inn).strip()} (ЦБ #{record_id})",
                "metadata": {
                    "source": "cbr.ru/inside/warning-list",
                    "inn": inn,
                    "name": row.get("Name"),
                    "org_type": row.get("OrgType"),
                    "finding": "Банк России выявил признаки нелегальной деятельности",
                    "signs": _signs(row.get("Sign")),
                    "added": row.get("DT"),
                    "closed": bool(row.get("Closed")),
                    "sites": row.get("Site"),
                    "comment": row.get("Comment"),
                    "impersonation": impersonation,
                    "url": DETAIL_URL.format(record_id),
                },
                # An impersonation record describes someone using this company's data, not the company.
                "confidence": 0.3 if impersonation else 0.95,
                "reliability": 0.95,
            })
        return obs


registry.register(CbrWarningListAdapter)
