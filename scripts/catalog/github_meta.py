"""Fetch stars, last push, archived flag and language for GitHub repositories.

Usage: python -I scripts/catalog/github_meta.py <raw.jsonl> <github_meta.json>

Reads every https://github.com/<owner>/<repo> URL in raw.jsonl and asks the
GitHub GraphQL API (through the authenticated `gh` CLI, read-only) about them
in batches. Results are written as {url: meta}; a missing repository maps to
null. Re-running skips URLs already in the output file, so an interrupted run
resumes where it stopped.
"""

from __future__ import annotations

import json
import subprocess
import sys
import time
from pathlib import Path

BATCH = 80

FIELDS = """
  url stargazerCount pushedAt isArchived isFork isDisabled
  primaryLanguage { name }
  description
  latestRelease { publishedAt }
"""


def query_batch(repos: list[tuple[str, str, str]]) -> dict[str, dict | None]:
    parts = []
    for i, (_, owner, name) in enumerate(repos):
        o = json.dumps(owner)
        n = json.dumps(name)
        parts.append(f"r{i}: repository(owner: {o}, name: {n}) {{ {FIELDS} }}")
    query = "query {\n" + "\n".join(parts) + "\n}"
    proc = None
    for attempt in range(5):
        proc = subprocess.run(
            ["gh", "api", "graphql", "-f", f"query={query}"],
            capture_output=True,
            check=False,
            text=True,
            encoding="utf-8",
        )
        # GraphQL answers missing repositories with partial data and errors;
        # gh then exits non-zero but still prints the JSON body.
        try:
            body = json.loads(proc.stdout)
        except json.JSONDecodeError:
            time.sleep(10 * (attempt + 1))
            continue
        data = body.get("data")
        if data is None:
            time.sleep(10 * (attempt + 1))
            continue
        out: dict[str, dict | None] = {}
        for i, (url, _, _) in enumerate(repos):
            repo = data.get(f"r{i}")
            if repo is None:
                out[url] = None
                continue
            out[url] = {
                "canonical": repo["url"].lower(),
                "stars": repo["stargazerCount"],
                "pushedAt": repo["pushedAt"],
                "releasedAt": (repo.get("latestRelease") or {}).get("publishedAt"),
                "archived": repo["isArchived"] or repo["isDisabled"],
                "fork": repo["isFork"],
                "language": (repo.get("primaryLanguage") or {}).get("name"),
                "description": repo.get("description"),
            }
        return out
    raise RuntimeError(f"GitHub API kept failing: {proc.stderr[:300] if proc else ''}")


def main() -> None:
    raw, out_path = Path(sys.argv[1]), Path(sys.argv[2])
    meta: dict[str, dict | None] = {}
    if out_path.exists():
        meta = json.loads(out_path.read_text(encoding="utf-8"))
    todo = []
    for line in raw.open(encoding="utf-8"):
        url = json.loads(line)["url"]
        if url.startswith("https://github.com/") and url not in meta:
            _, _, _, owner, name = url.split("/")[:5]
            todo.append((url, owner, name))
    print(f"to fetch: {len(todo)}", flush=True)
    for start in range(0, len(todo), BATCH):
        meta.update(query_batch(todo[start : start + BATCH]))
        if (start // BATCH) % 10 == 0:
            out_path.write_text(json.dumps(meta), encoding="utf-8")
            print(f"{start + BATCH}/{len(todo)}", flush=True)
    out_path.write_text(json.dumps(meta), encoding="utf-8")
    found = sum(1 for v in meta.values() if v)
    print(f"done: {len(meta)} urls, {found} found", flush=True)


if __name__ == "__main__":
    main()
