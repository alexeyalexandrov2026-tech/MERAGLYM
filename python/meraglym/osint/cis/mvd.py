import re
from typing import Any, Dict, List

from meraglym.osint import BaseAdapter, registry
from meraglym.osint._util import require_str, ru_http_client, ru_service_error

# Cards look like <div class="bs-item ..."> ... <a href="/wanted/person/123">ФИО</a> ... birth date
_CARD_RE = re.compile(r'href="(/wanted/[^"]+)"[^>]*>\s*([^<]{3,120})</a>')


def _name_tokens(text: str) -> List[str]:
    """Lower-cased name words; "ё" folds to "е", hyphens and punctuation split words."""
    return re.sub(r"[^\w]+", " ", text.lower().replace("ё", "е")).split()


class MvdAdapter(BaseAdapter):
    """MVD federal wanted list (мвд.рф/wanted) search by surname / full name.

    A card matches only when every word of the query is a whole word of the
    card's name ("Иванов" does not match "Иванова" or "Ивановский"). A name
    match is still not an identification: namesakes are common, so the entity
    keeps the card path in its value (two wanted people with the same name stay
    two entities) and the metadata says the match is by name only.

    мвд.рф rejects most non-RU IPs; set RU_PROXY_URL on non-RU hosts.
    """
    identifier = "mvd_wanted"
    region = "RU"
    version = "2.1.0"

    async def execute(self, payload: Dict[str, Any]) -> List[Dict[str, Any]]:
        target = require_str(payload, what="surname or full name")
        parts = target.split()
        query_tokens = _name_tokens(target)
        if not query_tokens:
            raise ValueError("INVALID_INPUT: 'value' (surname or full name) must contain letters.")
        params = {"last_name": parts[0]}
        if len(parts) > 1:
            params["first_name"] = parts[1]
        if len(parts) > 2:
            params["middle_name"] = parts[2]
        try:
            async with ru_http_client(timeout=30.0) as client:
                r = await client.get("https://xn--b1aew.xn--p1ai/wanted", params=params)
                r.raise_for_status()
                html = r.text
        except Exception as e:
            raise ru_service_error("мвд.рф", e)
        obs = []
        seen_paths = set()
        # A surname alone matches many unrelated people; a fuller name is a stronger (still unverified) match.
        confidence = 0.7 if len(query_tokens) >= 2 else 0.4
        for m in _CARD_RE.finditer(html):
            path = m.group(1)
            name = re.sub(r"\s+", " ", m.group(2)).strip()
            if path in seen_paths:
                continue
            name_tokens = set(_name_tokens(name))
            if not all(token in name_tokens for token in query_tokens):
                continue
            seen_paths.add(path)
            obs.append({
                "entity_type": "Person",
                # One wanted-list card is one record; the path keeps namesakes apart.
                "entity_value": f"{name} ({path})",
                "metadata": {
                    "source": "мвд.рф/wanted",
                    "query": target,
                    "full_name": name,
                    "url": "https://xn--b1aew.xn--p1ai" + path,
                    "match": "name only: a namesake is possible, verify against the card",
                },
                "confidence": confidence,
                "reliability": 0.9,
            })
        return obs


registry.register(MvdAdapter)
