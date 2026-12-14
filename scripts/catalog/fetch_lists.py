"""Download the README of every awesome list the catalogue is built from.

Usage: python -I scripts/catalog/fetch_lists.py <readme_dir>

The lists are the keys of LISTS in build_catalog.py (<owner>_<repo>); each
README is saved as <readme_dir>/<owner>_<repo>.md for parse_lists.py. Uses
GITHUB_TOKEN when set (higher rate limit). A list that cannot be fetched is
reported and skipped, and the run fails only if none could be fetched.
"""

from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_catalog import LISTS

UA = "meraglym-catalog-builder (https://github.com/alexeyalexandrov2026-tech/MERAGLYM)"


def _get(url: str, accept: str, auth: bool) -> bytes:
    headers = {"User-Agent": UA, "Accept": accept}
    token = os.environ.get("GITHUB_TOKEN")
    if auth and token:
        headers["Authorization"] = f"Bearer {token}"
    with urllib.request.urlopen(
        urllib.request.Request(url, headers=headers), timeout=60
    ) as res:
        return res.read()


def fetch(owner: str, repo: str) -> bytes:
    # The API's raw README is cut at 512 KB (awesome-mcp-servers is larger), so
    # it is only asked where the README lives and the file is read from there.
    meta = json.loads(
        _get(
            f"https://api.github.com/repos/{owner}/{repo}/readme",
            "application/vnd.github+json",
            True,
        )
    )
    return _get(meta["download_url"], "text/plain", False)


def main() -> None:
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    ok = 0
    for list_id in LISTS:
        owner, repo = list_id.split("_", 1)
        try:
            (out / f"{list_id}.md").write_bytes(fetch(owner, repo))
            ok += 1
        except (urllib.error.URLError, TimeoutError, KeyError, ValueError) as e:
            print(f"skipped {list_id}: {e}", flush=True)
    print(f"fetched {ok} of {len(LISTS)} lists", flush=True)
    if ok == 0:
        sys.exit(1)


if __name__ == "__main__":
    main()
