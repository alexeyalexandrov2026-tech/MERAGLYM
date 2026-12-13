import asyncio
import glob
import json
import os
import tempfile
from typing import Any

from meraglym.osint import BaseAdapter, registry
from meraglym.osint._util import (
    dependency_error,
    find_executable,
    read_json,
    run_tool,
    service_error,
)
from meraglym.osint.general._domain import is_within, require_domain

# Passive theHarvester sources that work without API keys.
DEFAULT_HARVESTER_SOURCES = "crtsh,hackertarget,rapiddns,otx,urlscan"
MAX_HOSTS = 500
MAX_EMAILS = 200


async def _run_subfinder(exe: str, domain: str) -> dict[str, set[str]]:
    """host -> set of passive sources that reported it."""
    rc, out, err = await run_tool([exe, "-d", domain, "-silent", "-oJ", "-timeout", "30", "-max-time", "4"],
                                  timeout=300)
    hosts: dict[str, set[str]] = {}
    for line in out.splitlines():
        try:
            row = json.loads(line)
        except ValueError:
            continue
        host = str(row.get("host") or "").strip().lower().rstrip(".") if isinstance(row, dict) else ""
        if host:
            hosts.setdefault(host, set()).add(f"subfinder:{row.get('source') or '?'}")
    if rc != 0 and not hosts:
        raise service_error(f"subfinder failed (rc={rc}): {(err or out)[-300:]}")
    return hosts


async def _run_theharvester(exe: str, domain: str) -> dict[str, Any]:
    sources = os.environ.get("THEHARVESTER_SOURCES") or DEFAULT_HARVESTER_SOURCES
    with tempfile.TemporaryDirectory(prefix="harvester-") as d:
        rc, out, err = await run_tool([exe, "-d", domain, "-b", sources, "-l", "300",
                                       "-f", os.path.join(d, "result.xml")], timeout=300, cwd=d)
        files = glob.glob(os.path.join(d, "*.json"))
        if not files:
            raise service_error(f"theHarvester wrote no JSON report (rc={rc}): {(err or out)[-300:]}")
        report = await read_json(files[0])
    return report if isinstance(report, dict) else {}


def _strings(value: Any) -> list[str]:
    return [str(v).strip() for v in value if str(v).strip()] if isinstance(value, list) else []


class DomainReconAdapter(BaseAdapter):
    """Passive subdomain and address discovery for a domain with subfinder and theHarvester.

    Both tools query public sources only (certificate transparency, passive DNS,
    search engines); nothing is sent to the target itself. Whichever tool is
    installed runs; the job fails with EXTERNAL_DEPENDENCY_UNAVAILABLE only when
    neither is.
    """
    identifier = "domain_recon"
    region = "GLOBAL"
    version = "1.0.0"

    async def execute(self, payload: dict[str, Any]) -> list[dict[str, Any]]:
        domain = require_domain(payload)
        subfinder = find_executable("subfinder", "SUBFINDER_PATH")
        harvester = find_executable("theHarvester", "THEHARVESTER_PATH")
        if not subfinder and not harvester:
            raise dependency_error("neither subfinder nor theHarvester found (set SUBFINDER_PATH / THEHARVESTER_PATH "
                                   "or put them on PATH / MERAGLYM_TOOLS_BIN).")
        tools = {name: exe for name, exe in (("subfinder", subfinder), ("theHarvester", harvester)) if exe}
        runners = {"subfinder": _run_subfinder, "theHarvester": _run_theharvester}
        results = await asyncio.gather(*(runners[name](exe, domain) for name, exe in tools.items()),
                                       return_exceptions=True)
        by_tool = dict(zip(tools, results))
        failures = {name: str(r)[:300] for name, r in by_tool.items() if isinstance(r, BaseException)}
        if len(failures) == len(tools):
            raise service_error("; ".join(f"{name}: {msg}" for name, msg in failures.items()))

        hosts: dict[str, set[str]] = {}
        host_ips: dict[str, set[str]] = {}
        emails: list[str] = []
        ips: list[str] = []
        asns: list[str] = []
        sub = by_tool.get("subfinder")
        if isinstance(sub, dict):
            for host, sources in sub.items():
                hosts.setdefault(host, set()).update(sources)
        harv = by_tool.get("theHarvester")
        if isinstance(harv, dict):
            for entry in _strings(harv.get("hosts")):
                # theHarvester reports "host" or "host:ip".
                host, _, ip = entry.lower().partition(":")
                host = host.rstrip(".")
                hosts.setdefault(host, set()).add("theHarvester")
                if ip:
                    host_ips.setdefault(host, set()).add(ip)
            emails = sorted({e.lower() for e in _strings(harv.get("emails"))
                             if is_within(e.lower().rpartition("@")[2], domain)})
            ips = sorted(set(_strings(harv.get("ips"))))
            asns = sorted(set(_strings(harv.get("asns"))))

        # Passive sources return unrelated names now and then; keep only the domain's own tree.
        in_scope = sorted(h for h in hosts if is_within(h, domain) and h != domain)
        summary = {
            "entity_type": "Domain",
            "entity_value": domain,
            "metadata": {
                "source": "domain_recon",
                "tools_run": [name for name in tools if name not in failures],
                "tools_failed": failures,
                "tools_missing": [name for name in runners if name not in tools],
                "subdomain_count": len(in_scope),
                "subdomains_truncated": len(in_scope) > MAX_HOSTS,
                "email_count": len(emails),
                "ips": ips[:200],
                "asns": asns,
            },
            "confidence": 0.8,
            "reliability": 0.75,
        }
        obs = [summary]
        for host in in_scope[:MAX_HOSTS]:
            obs.append({
                "entity_type": "Domain",
                "entity_value": host,
                "metadata": {"source": "domain_recon", "parent_domain": domain,
                             "reported_by": sorted(hosts[host]), "ips": sorted(host_ips.get(host, ()))},
                "confidence": 0.7,
                "reliability": 0.75,
            })
        for email in emails[:MAX_EMAILS]:
            obs.append({
                "entity_type": "Email",
                "entity_value": email,
                "metadata": {"source": "domain_recon", "reported_by": "theHarvester", "domain": domain},
                "confidence": 0.6,
                "reliability": 0.7,
            })
        return obs


registry.register(DomainReconAdapter)
