"""Build data/catalog/catalog.json: the OSINT Framework tree plus the imported tool lists.

Usage:
  python -I scripts/catalog/build_catalog.py urls <work_dir>
      Write <work_dir>/extra.jsonl: GitHub URLs of the bundled tree and of the
      curated CIS catalog, so github_meta.py can fetch them too.
  python -I scripts/catalog/build_catalog.py build <work_dir>
      Write data/catalog/catalog.json from public/arf.json, data/sources/cis-osint-71.md
      and, in <work_dir>: raw.jsonl (parse_lists.py), github_meta.json
      (github_meta.py), registry.json (registry_match.py), winget.json
      (winget_index.py).

Every tool gets a description, a 1-3 step instruction and a PowerShell
command: a winget package whose PackageUrl is the tool's own URL; else the
package the tool's repository publishes on PyPI, npm or crates.io; else
`go get` for Go libraries; else `git clone` of the repository; and for a
website, `Start-Process` with its address. Existing tree nodes keep their
place and text and get the same install fields. Imported tools go to the
existing section that fits them, or to one of four new sections for general
software.
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from parse_lists import normalize_url

ROOT = Path(__file__).resolve().parents[2]
ARF = ROOT / "public" / "arf.json"
# Not under public/: the web build would ship it as a static asset, and Workers
# assets are capped at 25 MiB a file. The seed build and the worker read it.
OUT = ROOT / "data" / "catalog" / "catalog.json"
CIS = ROOT / "data" / "sources" / "cis-osint-71.md"
# Tools whose link no longer works (domain gone, page removed). They are left
# out of the tree and of every source, so a rebuild does not bring them back.
REMOVED = ROOT / "data" / "catalog" / "removed.json"

WINGET = "winget install --id {id} -e --silent --accept-package-agreements --accept-source-agreements"

# Instruction templates: fixed English text (translated once in osint.ru.json).
STEPS = {
    "winget": "1. Open PowerShell.\n2. Paste the command and press Enter: winget installs the program.\n3. Start it from the Start menu.",
    "pip": "1. Install Python 3 if it is missing: winget install --id Python.Python.3.12 -e\n2. Run the command in PowerShell.\n3. Use the package as its README describes.",
    "npm": "1. Install Node.js if it is missing: winget install --id OpenJS.NodeJS.LTS -e\n2. Run the command in your project folder.\n3. Use the package as its README describes.",
    "npm-g": "1. Install Node.js if it is missing: winget install --id OpenJS.NodeJS.LTS -e\n2. Run the command: npm installs the tool globally.\n3. Run it by its name in the terminal.",
    "cargo-add": "1. Install Rust if it is missing: winget install --id Rustlang.Rustup -e\n2. Run the command in your Cargo project folder.\n3. Use the crate as its README describes.",
    "cargo-install": "1. Install Rust if it is missing: winget install --id Rustlang.Rustup -e\n2. Run the command: cargo builds and installs the program.\n3. Run it by its name in the terminal.",
    "go": "1. Install Go if it is missing: winget install --id GoLang.Go -e\n2. Run the command in your Go module folder.\n3. Import the package as its README describes.",
    "git": "1. Install Git if it is missing: winget install --id Git.Git -e\n2. Run the command to download the source code.\n3. Follow the README in the downloaded folder to build or run it.",
    "site": "1. Run the command or open the link: the site opens in your browser.\n2. Use the service online; nothing needs to be installed.",
}

# Where each list's items go: (top section, sub-folder or None, platform hint).
# Lists earlier in this table win when an item is in several lists.
NEW_LIBS = "Developer Libraries"
NEW_APPS = "Desktop Apps"
NEW_HOST = "Self-Hosted & Sysadmin"
NEW_DEV = "Developer Tools & Services"
LISTS: dict[str, tuple[str, str | None, str | None]] = {
    "jivoi_awesome-osint": ("@osint", None, None),
    "sbilly_awesome-security": ("@security", None, None),
    "lissy93_awesome-privacy": ("OpSec", None, None),
    "awelist_awesome-privacy": ("OpSec", None, None),
    "punkpeye_awesome-mcp-servers": ("AI Tools", "MCP Servers", None),
    "e2b-dev_awesome-ai-agents": ("AI Tools", "AI Agents", None),
    "korchasa_awesome-ai-agents": ("AI Tools", "AI Agents", None),
    "awelist_awesome-ai-agents": ("AI Tools", "AI Agents", None),
    "Shubhamsaboo_awesome-llm-apps": ("AI Tools", "AI Agents", None),
    "josephmisiti_awesome-machine-learning": ("AI Tools", "Machine Learning", None),
    "0PandaDEV_awesome-windows": (NEW_APPS, "Windows", "windows"),
    "jaywcjlove_awesome-mac": (NEW_APPS, "macOS", "macos"),
    "luong-komorebi_Awesome-Linux-Software": (NEW_APPS, "Linux", "linux"),
    "agarrharr_awesome-cli-apps": (NEW_APPS, "Command Line", None),
    "alebcay_awesome-shell": (NEW_APPS, "Command Line", None),
    "TaKO8Ki_awesome-alternatives-in-rust": (NEW_APPS, "Command Line", None),
    "tauri-apps_awesome-tauri": (NEW_APPS, "Cross-Platform (Tauri)", None),
    "awesome-selfhosted_awesome-selfhosted": (NEW_HOST, "Self-Hosted", None),
    "awesome-foss_awesome-sysadmin": (NEW_HOST, "Sysadmin", None),
    "veggiemonk_awesome-docker": (NEW_HOST, "Docker", None),
    "anderspitman_awesome-tunneling": (NEW_HOST, "Tunneling", None),
    "avelino_awesome-go": (NEW_LIBS, "Go", None),
    "rust-unofficial_awesome-rust": (NEW_LIBS, "Rust", None),
    "fffaraz_awesome-cpp": (NEW_LIBS, "C++", None),
    "vinta_awesome-python": (NEW_LIBS, "Python", None),
    "sorrycc_awesome-javascript": (NEW_LIBS, "JavaScript", None),
    "sindresorhus_awesome-nodejs": (NEW_LIBS, "Node.js", None),
    "dzharii_awesome-typescript": (NEW_LIBS, "TypeScript", None),
    "enaqx_awesome-react": (NEW_LIBS, "React", None),
    "vsouza_awesome-ios": (NEW_LIBS, "iOS", "ios"),
    "JStumpp_awesome-android": (NEW_LIBS, "Android", "android"),
    "ripienaar_free-for-dev": (NEW_DEV, "Free for Developers", "web"),
    "LisaDziuba_Awesome-Design-Tools": (NEW_DEV, "Design Tools", None),
    "viatsko_awesome-vscode": (NEW_DEV, "VS Code", None),
    "diegoleme_awesome-open-source-alternatives": (
        NEW_DEV,
        "Open-Source Alternatives",
        None,
    ),
    "dailydotdev_awesome-developer-essentials": (NEW_DEV, "Developer Essentials", None),
    "t18n_awesome-dev-tools": (NEW_DEV, "Other Tools", None),
    "devtoolsd_awesome-devtools": (NEW_DEV, "Other Tools", None),
    "upgundecha_awesome-toolbox": (NEW_DEV, "Other Tools", None),
    "aswsub_awesome-tools": (NEW_DEV, "Other Tools", None),
    "tsunejui_awesome-tools": (NEW_DEV, "Other Tools", None),
}
LIST_RANK = {name: i for i, name in enumerate(LISTS)}

# awesome-osint headings -> existing section (first matching pattern wins).
OSINT_SECTIONS = [
    (r"telegram|whatsapp", "Instant Messaging"),
    (r"username|gaming|music streaming", "Username"),
    (r"email|breach", "Email Address"),
    (r"phone", "Telephone Numbers"),
    (r"domain|dns|\bip\b", "Domain Name"),
    (r"geospatial|mapping|geoloc", "Geolocation Tools / Maps"),
    (r"company|business", "Business Records"),
    (r"people|expert", "People Search Engines"),
    (r"image|video|document|slides|file search", "Images / Videos / Docs"),
    (r"threat|cyber", "Cyber Threat Intelligence"),
    (r"dark web", "Dark Web"),
    (r"privacy|encryption|vpn", "OpSec"),
    (r"web monitoring|web history|website capture|offline browsing", "Archives"),
    (r"news|fact check|rss", "Disinformation & Media Verification"),
    (r"pastebin|forum|q&a", "Online Communities"),
    (r"maritime|vehicle|automobile", "Transportation"),
    (r"data and statistics|public record", "Public Records"),
    (
        r"social|instagram|vkontakte|tiktok|pinterest|linkedin|steam|tumblr|github",
        "Social Networks",
    ),
    (r"search|dork|keyword|academic", "Search Engines"),
]
SECURITY_SECTIONS = [
    (r"threat intelligence|honey|ids|siem|monitoring", "Cyber Threat Intelligence"),
    (r"forensic|anti-virus|malware|content disarm", "Malicious File Analysis"),
    (r"vpn|firewall|authentication", "OpSec"),
]
# The curated CIS catalog: its numbered groups -> section.
CIS_SECTIONS = {
    1: "Tools",
    2: "Geolocation Tools / Maps",
    3: "Username",
    4: "Instant Messaging",
    5: "Compliance & Risk Intelligence",
    6: "Cyber Threat Intelligence",
    7: "OpSec",
    8: "Archives",
    9: "Tools",
}

INSTALL_FIELDS = (
    "instruction",
    "command",
    "platform",
    "stars",
    "lastActivity",
    "archived",
)
PRE_RELEASE = re.compile(
    r"(beta|preview|nightly|dev|canary|insiders?|alpha|rc|portable)$", re.IGNORECASE
)
EMOJI_LEAD = re.compile(r"^[^\w(]+", re.UNICODE)


def clean_folder(name: str) -> str:
    name = EMOJI_LEAD.sub("", name).strip()
    name = re.sub(r"\s+", " ", name)
    return name[:60] or "Other"


def short_description(text: str | None) -> str | None:
    if not text:
        return None
    text = re.sub(r"\s+", " ", text).strip()
    sentences = re.split(r"(?<=[.!?])\s+", text)
    out = " ".join(sentences[:2]).strip()
    if len(out) > 300:
        out = out[:297].rsplit(" ", 1)[0] + "..."
    return out or None


def url_key(raw: str) -> str:
    """The normalized form of a tool URL (GitHub repos) or the URL itself."""
    return normalize_url(raw) or (
        raw if raw.startswith(("http://", "https://")) else ""
    )


def walk(node: dict, path: tuple[str, ...] = ()):
    yield node, path
    for child in node.get("children") or []:
        yield from walk(child, path + (node["name"],))


def parse_cis() -> list[dict]:
    """The curated CIS catalog: name, url, description, instruction, command, group."""
    items: list[dict] = []
    group = 0
    current: dict | None = None
    link = re.compile(r"\[([^\]]*)\]\([^)]*\)")
    for raw in CIS.read_text(encoding="utf-8").splitlines():
        line = link.sub(r"\1", raw).rstrip()
        m = re.match(r"^(\d+)\.\s+", line)
        if m:
            group = int(m.group(1))
            continue
        # "Name — url" or "Name — url и url2" (the first URL is the tool's home).
        m = re.match(
            r"^\s{0,2}\*\s+(.+?)\s+[—-]\s+(https?://\S+)(?:\s+и\s+https?://\S+)?\s*$",
            line,
        )
        if m:
            current = {
                "name": m.group(1).strip(),
                "url": m.group(2).strip(),
                "group": group,
            }
            items.append(current)
            continue
        if re.match(r"^\s{0,2}\*\s+Wireshark и Nmap\b", line):
            # One entry for two winget packages: kept as two tools.
            current = {
                "name": "Wireshark",
                "url": "https://www.wireshark.org/",
                "group": group,
                "also": "Nmap",
            }
            items.append(current)
            continue
        m = re.match(r"^\s+\*\s+(Описание|Инструкция|PowerShell):\s*(.*)$", line)
        if m and current is not None:
            key = {
                "Описание": "description",
                "Инструкция": "instruction",
                "PowerShell": "command",
            }[m.group(1)]
            current[key] = m.group(2).strip()
    out: list[dict] = []
    for item in items:
        if item.pop("also", None) == "Nmap":
            ids = re.findall(r"--id (\S+)", item.get("command") or "")
            base = {k: v for k, v in item.items() if k != "command"}
            out.append(
                {**base, "command": f"winget install --id {ids[0]} " if ids else None}
            )
            out.append(
                {
                    **base,
                    "name": "Nmap",
                    "url": "https://nmap.org/",
                    "command": f"winget install --id {ids[1]} "
                    if len(ids) > 1
                    else None,
                }
            )
        else:
            out.append(item)
    return out


def fix_cis_command(cmd: str | None, winget_ids: set[str]) -> str | None:
    if not cmd:
        return cmd
    # "winget install --id A --id B ..." installs only one package: split it.
    m = re.match(r"^winget install ((?:--id \S+ )+)", cmd)
    if m:
        ids = re.findall(r"--id (\S+)", m.group(1))
        known = [i for i in ids if i in winget_ids]
        if not known:
            return None
        return "; ".join(WINGET.format(id=i) for i in known)
    return cmd


class Builder:
    def __init__(self, work: Path):
        self.work = work
        self.tree = json.loads(ARF.read_text(encoding="utf-8"))
        self.meta: dict = json.loads(
            (work / "github_meta.json").read_text(encoding="utf-8")
        )
        reg_path = work / "registry.json"
        self.registry: dict = (
            json.loads(reg_path.read_text(encoding="utf-8"))
            if reg_path.exists()
            else {}
        )
        wg = json.loads((work / "winget.json").read_text(encoding="utf-8"))
        self.winget_by_url: dict[str, list[str]] = wg["byUrl"]
        self.winget_ids: set[str] = set(wg["ids"])
        self.root = self.tree if isinstance(self.tree, dict) else self.tree[0]
        self.stats: dict[str, int] = {}

    def count(self, key: str) -> None:
        self.stats[key] = self.stats.get(key, 0) + 1

    def folder(self, *names: str) -> dict:
        node = self.root
        for name in names:
            children = node.setdefault("children", [])
            found = next(
                (
                    c
                    for c in children
                    if c["name"] == name and c.get("type") == "folder"
                ),
                None,
            )
            if found is None:
                found = {"name": name, "type": "folder", "children": []}
                children.append(found)
            node = found
        return node

    def gh(self, url: str) -> dict | None:
        return self.meta.get(url) if url.startswith("https://github.com/") else None

    def winget_for(self, *urls: str | None) -> str | None:
        for url in urls:
            ids = self.winget_by_url.get(url or "")
            if ids:
                stable = [i for i in ids if not PRE_RELEASE.search(i)] or ids
                return min(stable, key=lambda i: (len(i), i))
        return None

    def install(
        self, url: str, meta: dict | None, list_id: str | None, headings: list[str]
    ) -> dict:
        """instruction, command, platform for a tool."""
        canonical = (meta or {}).get("canonical") or url
        wid = self.winget_for(url, canonical)
        if wid:
            self.count("cmd:winget")
            return {
                "instruction": STEPS["winget"],
                "command": WINGET.format(id=wid),
                "platform": "windows",
            }
        hint = LISTS.get(list_id or "", (None, None, None))[2]
        hit = self.registry.get(canonical)
        if hit:
            name = hit["name"]
            if hit["registry"] == "pypi":
                self.count("cmd:pip")
                return {
                    "instruction": STEPS["pip"],
                    "command": f"pip install {name}",
                    "platform": "windows,macos,linux",
                }
            if hit["registry"] == "npm":
                self.count("cmd:npm")
                if hit.get("bin") and list_id not in (
                    "sorrycc_awesome-javascript",
                    "dzharii_awesome-typescript",
                    "enaqx_awesome-react",
                ):
                    return {
                        "instruction": STEPS["npm-g"],
                        "command": f"npm install -g {name}",
                        "platform": "windows,macos,linux",
                    }
                return {
                    "instruction": STEPS["npm"],
                    "command": f"npm install {name}",
                    "platform": "windows,macos,linux",
                }
            if hit["registry"] == "crates":
                self.count("cmd:cargo")
                app = list_id != "rust-unofficial_awesome-rust" or any(
                    "application" in h.lower() for h in headings[:1]
                )
                if hit.get("bin") and app:
                    return {
                        "instruction": STEPS["cargo-install"],
                        "command": f"cargo install {name}",
                        "platform": "windows,macos,linux",
                    }
                return {
                    "instruction": STEPS["cargo-add"],
                    "command": f"cargo add {name}",
                    "platform": "windows,macos,linux",
                }
        if canonical.startswith("https://github.com/"):
            if list_id == "avelino_awesome-go" and (meta or {}).get("language") == "Go":
                self.count("cmd:go")
                return {
                    "instruction": STEPS["go"],
                    "command": f"go get {canonical.removeprefix('https://')}",
                    "platform": "windows,macos,linux",
                }
            self.count("cmd:git")
            return {
                "instruction": STEPS["git"],
                "command": f"git clone {canonical}",
                "platform": hint,
            }
        self.count("cmd:site")
        return {
            "instruction": STEPS["site"],
            "command": f'Start-Process "{url}"',
            "platform": hint or "web",
        }

    @staticmethod
    def rating(meta: dict | None) -> dict:
        if not meta:
            return {}
        dates = [d for d in (meta.get("pushedAt"), meta.get("releasedAt")) if d]
        return {
            "stars": meta.get("stars"),
            "lastActivity": max(dates)[:10] if dates else None,
            "archived": bool(meta.get("archived")),
        }

    def section_for(self, rec: dict, list_id: str) -> tuple[str, ...]:
        target, sub, _ = LISTS[list_id]
        headings = next(
            (x["headings"] for x in rec["lists"] if x["list"] == list_id),
            rec["headings"],
        )
        if target in ("@osint", "@security"):
            text = " ".join(headings).lower()
            table = OSINT_SECTIONS if target == "@osint" else SECURITY_SECTIONS
            return (next((s for pat, s in table if re.search(pat, text)), "Tools"),)
        if target == "OpSec":
            return ("OpSec",)
        path = [target]
        if sub:
            path.append(sub)
        if headings:
            path.append(clean_folder(headings[0]))
        return tuple(path)

    def build(self) -> None:
        removed = {
            url_key(r["url"]) for r in json.loads(REMOVED.read_text(encoding="utf-8"))
        }
        for node, _ in walk(self.root):
            kids = node.get("children")
            if kids:
                kept = [
                    c
                    for c in kids
                    if c.get("type") == "folder"
                    or url_key(c.get("url") or "") not in removed
                ]
                for _ in range(len(kids) - len(kept)):
                    self.count("removed")
                node["children"] = kept

        existing: dict[str, dict] = {}
        # A tool listed in several sections: the copies after the first get
        # the first copy's install fields and rating once the build is done.
        copies: dict[str, list[dict]] = {}
        for node, _ in walk(self.root):
            url = url_key(node.get("url") or "")
            if node.get("type") != "folder" and url:
                existing.setdefault(url, node)
                copies.setdefault(url, []).append(node)

        # 1. Every existing tool gets install fields (and a rating if it is a repository).
        for url, node in existing.items():
            meta = self.gh(url)
            node.update(
                {
                    k: v
                    for k, v in self.install(url, meta, None, []).items()
                    if v is not None
                }
            )
            node.update({k: v for k, v in self.rating(meta).items() if v is not None})
            self.count("existing")

        # 2. The curated CIS catalog: enrich what is there, add the rest.
        for item in parse_cis():
            url = normalize_url(item["url"]) or item["url"]
            if url_key(item["url"]) in removed:
                self.count("skip:removed")
                continue
            meta = self.gh(url)
            command = fix_cis_command(item.get("command"), self.winget_ids)
            if url in existing:
                node = existing[url]
                node.update(
                    {
                        k: v
                        for k, v in (
                            ("instruction", item.get("instruction")),
                            ("command", command),
                        )
                        if v
                    }
                )
                self.count("cis:enriched")
                continue
            generated = self.install(url, meta, None, [])
            node = {
                "name": item["name"],
                "type": "url",
                "url": item["url"],
                "description": short_description(item.get("description")),
                "instruction": item.get("instruction") or generated["instruction"],
                "command": command or generated["command"],
                **(
                    {"platform": generated["platform"]}
                    if generated.get("platform")
                    else {}
                ),
                **{k: v for k, v in self.rating(meta).items() if v is not None},
            }
            self.folder(CIS_SECTIONS.get(item["group"], "Tools")).setdefault(
                "children", []
            ).append(node)
            existing[url] = node
            self.count("cis:added")

        # 3. The tool lists.
        for line in (self.work / "raw.jsonl").open(encoding="utf-8"):
            rec = json.loads(line)
            url = rec["url"]
            if url_key(url) in removed:
                self.count("skip:removed")
                continue
            meta = self.gh(url)
            if meta is None and url.startswith("https://github.com/"):
                self.count("skip:repo-missing")
                continue
            if url in existing or (meta and meta.get("canonical") in existing):
                self.count("skip:already-on-site")
                continue
            lists = sorted(
                (x["list"] for x in rec["lists"] if x["list"] in LISTS),
                key=LIST_RANK.__getitem__,
            )
            if not lists:
                self.count("skip:list-not-mapped")
                continue
            list_id = lists[0]
            path = self.section_for(rec, list_id)
            headings = next(x["headings"] for x in rec["lists"] if x["list"] == list_id)
            node = {"name": rec["name"], "type": "url", "url": url}
            description = short_description(
                rec.get("description") or (meta or {}).get("description")
            )
            if description:
                node["description"] = description
            node.update(
                {
                    k: v
                    for k, v in self.install(url, meta, list_id, headings).items()
                    if v is not None
                }
            )
            node.update({k: v for k, v in self.rating(meta).items() if v is not None})
            self.folder(*path).setdefault("children", []).append(node)
            existing[url] = node
            if meta and meta.get("canonical"):
                existing[meta["canonical"]] = node
            self.count("added:" + path[0])

        for url, nodes in copies.items():
            first = existing[url]
            for node in nodes[1:]:
                node.update(
                    {k: first[k] for k in INSTALL_FIELDS if first.get(k) is not None}
                )
                self.count("existing:copy")

        OUT.write_text(
            json.dumps(self.tree, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )
        for k in sorted(self.stats):
            print(f"{k}: {self.stats[k]}")
        print(f"catalog.json: {OUT.stat().st_size / 1e6:.1f} MB")


def write_urls(work: Path) -> None:
    tree = json.loads(ARF.read_text(encoding="utf-8"))
    root = tree if isinstance(tree, dict) else tree[0]
    urls = {normalize_url(n.get("url") or "") for n, _ in walk(root)}
    urls |= {normalize_url(i["url"]) for i in parse_cis()}
    with (work / "extra.jsonl").open("w", encoding="utf-8") as f:
        for url in sorted(u for u in urls if u and u.startswith("https://github.com/")):
            f.write(json.dumps({"url": url}) + "\n")
    print(
        f"extra urls: {sum(1 for _ in (work / 'extra.jsonl').open(encoding='utf-8'))}"
    )


if __name__ == "__main__":
    mode, work_dir = sys.argv[1], Path(sys.argv[2])
    if mode == "urls":
        write_urls(work_dir)
    else:
        Builder(work_dir).build()
