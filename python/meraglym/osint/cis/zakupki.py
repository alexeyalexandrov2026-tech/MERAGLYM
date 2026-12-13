import html as html_lib
import re
from typing import Any

from meraglym.osint import BaseAdapter, registry
from meraglym.osint._util import (
    require_inn,
    ru_http_client,
    ru_service_error,
    service_error,
)

BASE = "https://zakupki.gov.ru"
SEARCHES = {
    # Реестр недобросовестных поставщиков (44-ФЗ / 223-ФЗ).
    "rnp": BASE + "/epz/dishonestsupplier/search/results.html",
    # Реестр контрактов: the INN matches the customer or the supplier side.
    "contracts": BASE + "/epz/contract/search/results.html",
}
MAX_ENTRIES = 20

_TOTAL_RE = re.compile(r'class="search-results__total"[^>]*>(.*?)</div>', re.DOTALL)
_ENTRY_RE = re.compile(r'class="registry-entry__header-mid__number"[^>]*>\s*<a[^>]*href="([^"]+)"[^>]*>(.*?)</a>', re.DOTALL)
_EMPTY_RE = re.compile(r"Поиск не дал результатов|ничего не найдено|noRecords", re.IGNORECASE)


def _text(fragment: str) -> str:
    return re.sub(r"\s+", " ", html_lib.unescape(re.sub(r"<[^>]+>", " ", fragment))).strip()


def parse_results(page: str) -> dict[str, Any]:
    """Count and first entries of one ЕИС search results page.

    Raises when the page has neither a results counter, entries nor the
    "no results" text: that is a captcha, a maintenance page or a changed
    layout, and reading it as "nothing found" would be wrong.
    """
    entries = []
    for href, label in _ENTRY_RE.findall(page):
        href = html_lib.unescape(href)
        entries.append({"number": _text(label).lstrip("№ ").strip(),
                        "url": href if href.startswith("http") else BASE + href})
    total_match = _TOTAL_RE.search(page)
    if total_match:
        digits = re.sub(r"\D", "", _text(total_match.group(1)))
        total = int(digits) if digits else len(entries)
        at_least = "более" in total_match.group(1).lower()
    elif entries:
        total, at_least = len(entries), False
    elif _EMPTY_RE.search(page):
        total, at_least = 0, False
    else:
        raise service_error("zakupki.gov.ru returned a page without search results (captcha or layout change).")
    return {"total": total, "at_least": at_least, "entries": entries[:MAX_ENTRIES]}


class ZakupkiAdapter(BaseAdapter):
    """ЕИС (zakupki.gov.ru): an INN's public procurement contracts and dishonest-supplier records.

    Searches the register of contracts and the register of dishonest suppliers
    (РНП) for the INN. Counts come from ЕИС's own results counter ("более N"
    is kept as ``at_least``). ЕИС rejects most non-RU IPs; set RU_PROXY_URL.
    """
    identifier = "zakupki_check"
    region = "RU"
    version = "1.0.0"

    async def execute(self, payload: dict[str, Any]) -> list[dict[str, Any]]:
        inn = require_inn(payload)
        results: dict[str, dict[str, Any]] = {}
        try:
            async with ru_http_client(timeout=45.0) as client:
                for kind, url in SEARCHES.items():
                    r = await client.get(url, params={"searchString": inn, "morphology": "on"})
                    r.raise_for_status()
                    results[kind] = {"search_url": str(r.url), "page": r.text}
        except Exception as e:
            raise ru_service_error("zakupki.gov.ru", e)
        parsed = {kind: parse_results(res["page"]) | {"search_url": res["search_url"]}
                  for kind, res in results.items()}
        rnp, contracts = parsed["rnp"], parsed["contracts"]
        return [{
            "entity_type": "Person" if len(inn) == 12 else "Company",
            "entity_value": inn,
            "metadata": {
                "source": "zakupki.gov.ru",
                "inn": inn,
                "in_dishonest_supplier_register": rnp["total"] > 0,
                "rnp": rnp,
                "contracts": contracts,
                "note": "РНП and contracts are matched by ЕИС full-text search on the INN; open each record to confirm.",
            },
            "confidence": 0.85,
            "reliability": 0.9,
        }]


registry.register(ZakupkiAdapter)
