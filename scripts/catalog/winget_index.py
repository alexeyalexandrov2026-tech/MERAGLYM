"""Index microsoft/winget-pkgs by the project URL each package declares.

Usage: python -I scripts/catalog/winget_index.py <winget-pkgs checkout> <winget.json>

Reads every manifests/**/*.locale.en-US.yaml (a sparse checkout of the
repository is enough) and maps the normalized PackageUrl to the package
identifiers that declare it. Output: {"byUrl": {url: [ids]}, "ids": [all ids]}.
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from parse_lists import normalize_url

KEY = re.compile(
    r"^(PackageIdentifier|PackageUrl):\s*['\"]?(.*?)['\"]?\s*$", re.MULTILINE
)


def main() -> None:
    root, out = Path(sys.argv[1]), Path(sys.argv[2])
    by_url: dict[str, set[str]] = {}
    ids: set[str] = set()
    for path in (root / "manifests").rglob("*.locale.en-US.yaml"):
        text = path.read_text(encoding="utf-8", errors="replace")
        fields = dict(KEY.findall(text))
        pid = fields.get("PackageIdentifier")
        if not pid:
            continue
        ids.add(pid)
        url = normalize_url(fields.get("PackageUrl") or "")
        if url:
            by_url.setdefault(url, set()).add(pid)
    out.write_text(
        json.dumps(
            {"byUrl": {u: sorted(v) for u, v in by_url.items()}, "ids": sorted(ids)}
        ),
        encoding="utf-8",
    )
    print(f"ids={len(ids)} urls={len(by_url)}")


if __name__ == "__main__":
    main()
