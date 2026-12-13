import json
from typing import Any

from meraglym.osint import BaseAdapter, registry
from meraglym.osint._util import (
    dependency_error,
    find_executable,
    run_tool,
    service_error,
)
from meraglym.osint.general._domain import require_domain

MAX_LOOKALIKES = 300


def _list(value: Any) -> list[str]:
    # dnstwist leaves "!ServFail" style markers in DNS fields when a lookup fails.
    return [str(v) for v in value if str(v) and not str(v).startswith("!")] if isinstance(value, list) else []


class TyposquatAdapter(BaseAdapter):
    """dnstwist: registered look-alike domains (typos, homoglyphs, swapped TLDs) of a domain.

    Only permutations that resolve in DNS are returned. A registered look-alike is
    not proof of abuse: many are parked, defensive or unrelated. One with a mail
    server (MX) is the usual phishing signal, so it is flagged.
    """
    identifier = "typosquat_check"
    region = "GLOBAL"
    version = "1.0.0"

    async def execute(self, payload: dict[str, Any]) -> list[dict[str, Any]]:
        domain = require_domain(payload)
        exe = find_executable("dnstwist", "DNSTWIST_PATH")
        if not exe:
            raise dependency_error("dnstwist executable not found (pip install dnstwist or set DNSTWIST_PATH).")
        rc, out, err = await run_tool([exe, "--registered", "--format", "json", "--threads", "16", domain],
                                      timeout=420)
        try:
            rows = json.loads(out)
        except ValueError:
            raise service_error(f"dnstwist returned no JSON (rc={rc}): {(err or out)[-300:]}")
        if not isinstance(rows, list):
            raise service_error("dnstwist returned an unexpected JSON shape.")
        found = []
        for row in rows:
            if not isinstance(row, dict):
                continue
            name = str(row.get("domain") or "").lower()
            if not name or name == domain or str(row.get("fuzzer") or "").startswith("*"):
                continue  # "*original" is the input domain itself
            found.append(row)
        with_mx = [r for r in found if _list(r.get("dns_mx"))]
        obs = [{
            "entity_type": "Domain",
            "entity_value": domain,
            "metadata": {
                "source": "dnstwist",
                "registered_lookalikes": len(found),
                "with_mail_server": len(with_mx),
                "truncated": len(found) > MAX_LOOKALIKES,
                "note": "registered look-alikes are leads, not proof of abuse",
            },
            "confidence": 0.85,
            "reliability": 0.8,
        }]
        # Look-alikes that can receive mail first: they are the ones worth checking.
        for row in sorted(found, key=lambda r: (not _list(r.get("dns_mx")), str(r.get("domain"))))[:MAX_LOOKALIKES]:
            mx = _list(row.get("dns_mx"))
            obs.append({
                "entity_type": "Domain",
                "entity_value": str(row["domain"]).lower(),
                "metadata": {
                    "source": "dnstwist",
                    "lookalike_of": domain,
                    "fuzzer": row.get("fuzzer"),
                    "dns_a": _list(row.get("dns_a")),
                    "dns_aaaa": _list(row.get("dns_aaaa")),
                    "dns_ns": _list(row.get("dns_ns")),
                    "dns_mx": mx,
                    "has_mail_server": bool(mx),
                },
                "confidence": 0.6 if mx else 0.4,
                "reliability": 0.8,
            })
        return obs


registry.register(TyposquatAdapter)
