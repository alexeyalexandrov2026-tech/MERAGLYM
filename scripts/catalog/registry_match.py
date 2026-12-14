"""Find the package a GitHub repository publishes on PyPI, npm or crates.io.

Usage: python -I scripts/catalog/registry_match.py <github_meta.json> <registry.json>

For each repository whose main language is Python, JavaScript/TypeScript or
Rust, the registry is asked for a package named like the repository. The
match is kept only when the package itself names that repository as its
source, so a different project that happens to share the name is never
used. Results: {repo_url: {"registry": "pypi"|"npm"|"crates", "name": str,
"bin": bool}}. Re-running skips repositories already checked.
"""

from __future__ import annotations

import json
import re
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

UA = "meraglym-catalog-builder (https://github.com/alexeyalexandrov2026-tech/MERAGLYM)"
LANG_REGISTRY = {
    "Python": "pypi",
    "JavaScript": "npm",
    "TypeScript": "npm",
    "Rust": "crates",
}


def get_json(url: str) -> dict | None:
    req = urllib.request.Request(
        url, headers={"User-Agent": UA, "Accept": "application/json"}
    )
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=20) as res:
                return json.loads(res.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            if e.code == 429:
                time.sleep(5 * (attempt + 1))
                continue
            return None
        except (urllib.error.URLError, TimeoutError, ConnectionError, ValueError):
            time.sleep(2 * (attempt + 1))
    return None


def mentions(text: str | None, repo: str) -> bool:
    """True when `text` contains a link to github.com/<owner>/<repo>."""
    if not text:
        return False
    owner_repo = repo.removeprefix("https://github.com/")
    pattern = r"github\.com[/:]" + re.escape(owner_repo) + r"(?:\.git)?(?:[/#?\"'\s]|$)"
    return re.search(pattern, text.lower()) is not None


def candidates(repo: str) -> list[str]:
    name = repo.rsplit("/", 1)[1]
    out = [name]
    for suffix in ("-py", ".py", "-js", ".js", "-rs", "-rust"):
        if name.endswith(suffix) and len(name) > len(suffix):
            out.append(name[: -len(suffix)])
    if name.startswith(("py-", "python-", "node-")):
        out.append(name.split("-", 1)[1])
    return list(dict.fromkeys(out))


def check_pypi(repo: str) -> dict | None:
    for name in candidates(repo):
        data = get_json(f"https://pypi.org/pypi/{name}/json")
        if not data:
            continue
        info = data.get("info") or {}
        blob = json.dumps(
            [info.get("home_page"), info.get("project_urls"), info.get("download_url")]
        )
        if mentions(blob, repo):
            return {"registry": "pypi", "name": info.get("name") or name, "bin": False}
    return None


def check_npm(repo: str) -> dict | None:
    for name in candidates(repo):
        data = get_json(f"https://registry.npmjs.org/{name}/latest")
        if not data:
            continue
        repository = data.get("repository")
        url = repository.get("url") if isinstance(repository, dict) else repository
        if mentions(json.dumps([url, data.get("homepage")]), repo):
            return {
                "registry": "npm",
                "name": data.get("name") or name,
                "bin": bool(data.get("bin")),
            }
    return None


def check_crates(repo: str) -> dict | None:
    for name in candidates(repo):
        time.sleep(1.0)  # crates.io asks crawlers for at most one request a second
        data = get_json(f"https://crates.io/api/v1/crates/{name}")
        if not data:
            continue
        crate = data.get("crate") or {}
        if mentions(json.dumps([crate.get("repository"), crate.get("homepage")]), repo):
            versions = data.get("versions") or []
            bins = versions[0].get("bin_names") if versions else None
            return {
                "registry": "crates",
                "name": crate.get("name") or name,
                "bin": bool(bins),
            }
    return None


CHECK = {"pypi": check_pypi, "npm": check_npm, "crates": check_crates}


def main() -> None:
    meta = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    out_path = Path(sys.argv[2])
    done: dict = (
        json.loads(out_path.read_text(encoding="utf-8")) if out_path.exists() else {}
    )
    jobs: dict[str, list[str]] = {"pypi": [], "npm": [], "crates": []}
    for url, m in meta.items():
        if not m:
            continue
        repo = m.get("canonical") or url
        registry = LANG_REGISTRY.get(m.get("language") or "")
        if registry and repo not in done:
            jobs[registry].append(repo)
    print({k: len(v) for k, v in jobs.items()}, flush=True)

    def run(registry: str, repos: list[str], workers: int) -> None:
        with ThreadPoolExecutor(workers) as pool:
            for repo, hit in zip(repos, pool.map(CHECK[registry], repos)):
                done[repo] = hit
        out_path.write_text(json.dumps(done), encoding="utf-8")
        print(
            registry,
            "matched",
            sum(1 for r in repos if done.get(r)),
            "of",
            len(repos),
            flush=True,
        )

    run("pypi", jobs["pypi"], 16)
    run("npm", jobs["npm"], 16)
    run("crates", jobs["crates"], 1)


if __name__ == "__main__":
    main()
