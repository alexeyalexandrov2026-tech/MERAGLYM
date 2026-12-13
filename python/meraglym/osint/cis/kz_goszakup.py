import html as html_lib
import re
from typing import Any

from meraglym.osint import BaseAdapter, registry
from meraglym.osint._util import service_error
from meraglym.osint.cis._kz import kz_entity_type, kz_http_client, require_bin_iin

SEARCH_URL = "https://goszakup.gov.kz/ru/registry/rnu"
MAX_RECORDS = 50

_SHOWN_RE = re.compile(r"Показано\s+c\s+\d+\s+по\s+\d+\s+из\s+(\d+)\s+записей")
_TABLE_RE = re.compile(r'<table[^>]*id="search-result"[^>]*>(.*?)</table>', re.DOTALL)
_ROW_RE = re.compile(r"<tr[^>]*>(.*?)</tr>", re.DOTALL)
_CELL_RE = re.compile(r"<td[^>]*>(.*?)</td>", re.DOTALL)
# Columns of the per-supplier table, in page order.
_COLUMNS = ("record", "customer", "customer_bin", "supplier", "supplier_bin_iin", "supplier_inn_unp",
            "decision_number", "decision_date", "submitted_at", "included_at")


def _text(fragment: str) -> str:
    return re.sub(r"\s+", " ", html_lib.unescape(re.sub(r"<[^>]+>", " ", fragment))).strip()


def parse_search(page: str, code: str) -> tuple[int, str | None]:
    """Total matches for the БИН/ИИН filter and the link to its records page."""
    shown = _SHOWN_RE.search(page)
    if not shown:
        raise service_error("goszakup.gov.kz returned a page without the РНУ search results (layout change?).")
    link = re.search(rf'href="([^"]*/registry/rnu/\d+/{code})"', page)
    return int(shown.group(1)), html_lib.unescape(link.group(1)) if link else None


def parse_records(page: str) -> list[dict[str, str]]:
    table = _TABLE_RE.search(page)
    if not table:
        raise service_error("goszakup.gov.kz РНУ records page has no records table (layout change?).")
    records = []
    for row in _ROW_RE.findall(table.group(1)):
        cells = [_text(c) for c in _CELL_RE.findall(row)]
        if len(cells) == len(_COLUMNS):
            records.append(dict(zip(_COLUMNS, cells)))
    return records


class KzGoszakupRnuAdapter(BaseAdapter):
    """Kazakhstan register of unreliable public procurement participants (РНУ, goszakup.gov.kz).

    A participant enters РНУ by a court or authorised body decision (failed or
    evaded contracts, false documents) and is barred from public procurement
    while listed. Each record names the customer, the decision and the
    inclusion date. Founders' details shown on the application pages are not
    collected.
    """
    identifier = "kz_goszakup_rnu"
    region = "KZ"
    version = "1.0.0"

    async def execute(self, payload: dict[str, Any]) -> list[dict[str, Any]]:
        code = require_bin_iin(payload)
        try:
            async with kz_http_client(timeout=40.0) as client:
                r = await client.get(SEARCH_URL, params={"filter[biin]": code})
                r.raise_for_status()
                total, link = parse_search(r.text, code)
                records: list[dict[str, str]] = []
                if total and link:
                    detail = await client.get(link)
                    detail.raise_for_status()
                    records = parse_records(detail.text)
        except RuntimeError:
            raise
        except Exception as e:
            raise service_error(f"goszakup.gov.kz unreachable ({type(e).__name__}: {str(e)[:200]})")
        if total and not records:
            raise service_error("goszakup.gov.kz reported РНУ matches but its records page listed none.")
        own = [rec for rec in records if rec["supplier_bin_iin"] == code]
        return [{
            "entity_type": kz_entity_type(code),
            "entity_value": code,
            "metadata": {
                "source": "goszakup.gov.kz/ru/registry/rnu",
                "bin_iin": code,
                "in_unreliable_suppliers_register": bool(own),
                "records": len(own),
                "supplier_name": own[0]["supplier"] if own else None,
                "entries": [{k: v for k, v in rec.items() if k not in ("supplier", "supplier_bin_iin")}
                            for rec in own[:MAX_RECORDS]],
                "records_url": link,
            },
            "confidence": 0.95,
            "reliability": 0.95,
        }]


registry.register(KzGoszakupRnuAdapter)
