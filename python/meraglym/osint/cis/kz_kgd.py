import os
from typing import Any

from meraglym.osint import BaseAdapter, registry
from meraglym.osint._util import credential_error, service_error
from meraglym.osint.cis._kz import kz_http_client, require_bin_iin

DEFAULT_HOST = "https://kgd.gov.kz"  # moved from portal.kgd.gov.kz in Nov 2026
UNRELIABLE_PATH = "/services/isnaportal/public/taxpayer-data/search"
LIQUIDATED_PATH = "/services/isnaportalsync/public/find-liquidated-taxpayer"


def _check(response: Any, what: str) -> Any:
    # КГД documents 403 as "not authorised" and 404 as "access to the service denied".
    if response.status_code in (401, 403, 404):
        raise credential_error(f"КГД rejected KGD_PORTAL_TOKEN for {what} (HTTP {response.status_code}).")
    if response.status_code != 200:
        raise service_error(f"КГД {what} returned HTTP {response.status_code}.")
    try:
        return response.json()
    except ValueError:
        raise service_error(f"КГД {what} did not return JSON.")


def _unreliable_entries(data: Any, code: str) -> tuple[str | None, str | None, list[dict[str, Any]]]:
    name = director = None
    entries: list[dict[str, Any]] = []
    for item in data if isinstance(data, list) else []:
        if not isinstance(item, dict) or str(item.get("iin") or "") != code:
            continue
        name = name or item.get("name") or item.get("fullName")
        director = director or item.get("directorFullName")
        for row in item.get("taxpayerDataList") or []:
            if isinstance(row, dict):
                entries.append({
                    "category": row.get("unreliableTaxpayerDataCategory"),
                    "order_date": row.get("dataReportDate"),
                    "act_type": row.get("actType"),
                    "act_number": row.get("actNumber"),
                    "act_date": row.get("actCreateDate"),
                    "tax_office": row.get("taxOrgCode"),
                })
    return name, director, entries


def _liquidation(data: Any, code: str) -> dict[str, Any] | None:
    content = ((data or {}).get("taxpayers") or {}).get("content") if isinstance(data, dict) else None
    for row in content if isinstance(content, list) else []:
        if isinstance(row, dict) and str(row.get("iinBin") or "") == code:
            return {"name": row.get("ru"), "begin_date": row.get("beginDate"), "taxpayer_type": row.get("type")}
    return None


class KzKgdRiskAdapter(BaseAdapter):
    """Kazakhstan State Revenue Committee (КГД): unreliable-taxpayer lists and liquidation stage by БИН/ИИН.

    The unreliable-taxpayer service covers КГД's published categories (false
    enterprises, inactive taxpayers, registration declared invalid, and others),
    each with the order and inspection act. The liquidation service shows whether
    the taxpayer is being wound up and since when.

    КГД issues the API token on request (kgd.gov.kz -> API сервисы ->
    "Создать обращение"); set it as KGD_PORTAL_TOKEN. KGD_PORTAL_HOST overrides
    the portal host. Directors' ИИН and РНН from the response are not kept.
    """
    identifier = "kz_kgd_risk"
    region = "KZ"
    version = "1.0.0"

    async def execute(self, payload: dict[str, Any]) -> list[dict[str, Any]]:
        code = require_bin_iin(payload)
        token = os.environ.get("KGD_PORTAL_TOKEN")
        if not token:
            raise credential_error("set KGD_PORTAL_TOKEN (КГД API token: kgd.gov.kz -> API сервисы).")
        host = (os.environ.get("KGD_PORTAL_HOST") or DEFAULT_HOST).rstrip("/")
        headers = {"X-Portal-Token": token, "Accept": "application/json"}
        try:
            async with kz_http_client(timeout=40.0) as client:
                unreliable = await client.post(host + UNRELIABLE_PATH, headers=headers,
                                               json={"taxPayerCode": code, "language": "ru"})
                liquidated = await client.get(host + LIQUIDATED_PATH, headers=headers,
                                              params={"taxpayerCode": code, "page": 0, "pageSize": 10})
        except Exception as e:
            raise service_error(f"КГД portal unreachable ({type(e).__name__}: {str(e)[:200]})")
        name, director, entries = _unreliable_entries(_check(unreliable, "unreliable-taxpayer search"), code)
        liquidation = _liquidation(_check(liquidated, "liquidation search"), code)
        return [{
            "entity_type": "Company",
            "entity_value": code,
            "metadata": {
                "source": "kgd.gov.kz",
                "bin_iin": code,
                "name": name or (liquidation or {}).get("name"),
                "director": director,
                "unreliable": bool(entries),
                "unreliable_categories": sorted({e["category"] for e in entries if e["category"]}),
                "unreliable_entries": entries,
                "in_liquidation": liquidation is not None,
                "liquidation": liquidation,
            },
            "confidence": 0.95,
            "reliability": 0.95,
        }]


registry.register(KzKgdRiskAdapter)
