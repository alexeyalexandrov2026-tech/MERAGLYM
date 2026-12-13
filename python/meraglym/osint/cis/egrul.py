from typing import Any

from meraglym.osint import BaseAdapter, registry
from meraglym.osint._util import require_inn
from meraglym.osint.cis._atomno import call, import_client, to_dict


class EgrulAdapter(BaseAdapter):
    """EGRUL/EGRIP (egrul.nalog.ru) company/entrepreneur lookup by INN or OGRN.

    A company comes with its registered address (REGISTERED_AT) and, for a legal
    entity, its head as a Person (DIRECTOR_OF the company).
    """
    identifier = "egrul_registry"
    region = "RU"
    version = "2.0.0"

    async def execute(self, payload: dict[str, Any]) -> list[dict[str, Any]]:
        value = payload.get("value")
        if not value and payload.get("pdf_url"):
            raise ValueError("INVALID_INPUT: EGRUL PDF parsing is not supported; pass 'value' (INN/OGRN).")
        import_client("egrul", "EgrulClient")  # fail fast if the library is missing
        value = str(value or "").strip()
        if value.isdigit() and len(value) in (13, 15):
            hits = await call("egrul.nalog.ru", "egrul", "EgrulClient", "search_by_ogrn", value)
        else:
            value = require_inn({"value": value})
            hits = await call("egrul.nalog.ru", "egrul", "EgrulClient", "search_by_inn", value)
        observations: list[dict[str, Any]] = []
        for h in hits or []:
            inn = h.inn or value
            company: dict[str, Any] = {
                "entity_type": "Company",
                "entity_value": inn,
                "metadata": {"source": "egrul.nalog.ru", **to_dict(h)},
                "confidence": 0.99,
                "reliability": 0.95,
            }
            address = (getattr(h, "address", None) or "").strip()
            if address:
                company["relationships"] = [
                    {"type": "REGISTERED_AT", "target_type": "Location", "target_value": address, "confidence": 0.95}
                ]
            observations.append(company)
            director = (getattr(h, "director_name", None) or "").strip()
            # An entrepreneur (ИП) is the person themselves; only a legal entity
            # has a separate head. The value names the company so two namesakes
            # heading different companies stay two people (see AGENTS.md).
            if director and not getattr(h, "is_individual", False):
                observations.append({
                    "entity_type": "Person",
                    "entity_value": f"{director} (руководитель, ИНН {inn})",
                    "metadata": {"source": "egrul.nalog.ru", "name": director,
                                 "position": getattr(h, "director_position", None), "company_inn": inn},
                    "confidence": 0.95,
                    "reliability": 0.95,
                    "relationships": [
                        {"type": "DIRECTOR_OF", "target_type": "Company", "target_value": inn, "confidence": 0.95}
                    ],
                })
        return observations


registry.register(EgrulAdapter)
