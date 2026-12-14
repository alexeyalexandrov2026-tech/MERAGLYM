"""Parse downloaded awesome-list READMEs into one de-duplicated JSONL file.

Usage: python -I scripts/catalog/parse_lists.py <readme_dir> <out.jsonl>

Each README is named <owner>_<repo>.md. Every list item of the form
"[Name](url) - description" becomes a record with the list it came from and
the headings above it. Records are de-duplicated by normalized URL; the first
list (alphabetical) wins, and every list an item appears in is kept in
"lists" so the mapper can use their headings too.
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

# Lists of lists: their items are catalogs, not tools.
SKIP_LISTS = {"sindresorhus_awesome", "EbookFoundation_free-programming-books"}

# Headings whose items are not tools.
SKIP_HEADING = re.compile(
    r"contribut|licen[cs]e|related|other awesome|awesome lists|sponsor|backers|footnote|"
    r"table of contents|contents|credits|community|blogs?$|podcast|newsletter|"
    r"books?$|courses?$|tutorials?$|videos?$|articles?$|talks?$|conferences?$|"
    r"people to follow|twitter|reddit|websites?$|resources?$|readings?$",
    re.IGNORECASE,
)

ITEM = re.compile(
    r"^\s*(?:[-*+]|\d+\.)\s+(?:\*\*)?\[(?P<name>[^\]]+)\]\((?P<url>[^)\s]+)\)(?:\*\*)?(?P<rest>.*)$"
)
HEADING = re.compile(r"^(#{1,6})\s+(.*?)\s*#*\s*$")
MD_LINK = re.compile(r"!?\[([^\]]*)\]\([^)]*\)")
HTML_TAG = re.compile(r"<[^>]+>")
EMOJI = re.compile(r":[a-z0-9_+-]+:")


def normalize_url(url: str) -> str | None:
    url = url.strip().strip("<>")
    if not url.lower().startswith(("http://", "https://")):
        return None
    parts = urlsplit(url)
    host = parts.netloc.lower()
    host = host.removeprefix("www.")
    path = parts.path.rstrip("/")
    if host == "github.com":
        segs = [s for s in path.split("/") if s]
        if len(segs) < 2:
            return None
        owner, repo = segs[0], segs[1]
        repo = repo.removesuffix(".git")
        if len(segs) > 2 and segs[2] not in ("tree", "blob", "wiki", "releases"):
            # Deep links (issues, pulls, sub-pages) are not a tool of their own.
            return None
        return f"https://github.com/{owner.lower()}/{repo.lower()}"
    return urlunsplit(("https", host, path, parts.query, ""))


def clean_text(text: str) -> str:
    text = MD_LINK.sub(r"\1", text)
    text = HTML_TAG.sub("", text)
    text = EMOJI.sub("", text)
    text = re.sub(r"[`*_]", "", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text.lstrip("-–—:|, ").strip()


def clean_heading(text: str) -> str:
    return re.sub(
        r"\s+", " ", EMOJI.sub("", MD_LINK.sub(r"\1", HTML_TAG.sub("", text)))
    ).strip(" #*`")


def parse(path: Path) -> list[dict]:
    list_id = path.stem
    records = []
    stack: list[tuple[int, str]] = []
    in_code = False
    for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
        if line.lstrip().startswith("```"):
            in_code = not in_code
            continue
        if in_code:
            continue
        h = HEADING.match(line)
        if h:
            level = len(h.group(1))
            while stack and stack[-1][0] >= level:
                stack.pop()
            stack.append((level, clean_heading(h.group(2))))
            continue
        m = ITEM.match(line)
        if not m:
            continue
        headings = [t for lvl, t in stack if lvl > 1]
        if any(SKIP_HEADING.search(t) for t in headings):
            continue
        url = normalize_url(m.group("url"))
        if not url:
            continue
        name = clean_text(m.group("name"))
        if not name or len(name) > 80:
            continue
        records.append(
            {
                "name": name,
                "url": url,
                "description": clean_text(m.group("rest"))[:400],
                "list": list_id,
                "headings": headings,
            }
        )
    return records


def main() -> None:
    src, out = Path(sys.argv[1]), Path(sys.argv[2])
    by_url: dict[str, dict] = {}
    per_list: dict[str, int] = {}
    for path in sorted(src.glob("*.md")):
        if path.stem in SKIP_LISTS:
            continue
        recs = parse(path)
        per_list[path.stem] = len(recs)
        for r in recs:
            seen = by_url.get(r["url"])
            if seen is None:
                r["lists"] = [{"list": r["list"], "headings": r["headings"]}]
                by_url[r["url"]] = r
            else:
                seen["lists"].append({"list": r["list"], "headings": r["headings"]})
                if not seen["description"] and r["description"]:
                    seen["description"] = r["description"]
    with out.open("w", encoding="utf-8") as f:
        for r in by_url.values():
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    print(f"lists={len(per_list)} items={sum(per_list.values())} unique={len(by_url)}")


if __name__ == "__main__":
    main()
