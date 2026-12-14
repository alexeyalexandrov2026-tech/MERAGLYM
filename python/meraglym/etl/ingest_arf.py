import argparse
import json
import os
from datetime import UTC, datetime

from pydantic import BaseModel, ValidationError

from meraglym.db.session import get_db_connection


class ArfNode(BaseModel):
    name: str
    type: str | None = None
    url: str | None = None
    description: str | None = None
    status: str | None = None
    pricing: str | None = None
    bestFor: str | None = None
    input: str | None = None
    output: str | None = None
    opsec: str | None = None
    opsecNote: str | None = None
    localInstall: bool | None = None
    googleDork: bool | None = None
    registration: bool | None = None
    editUrl: bool | None = None
    api: bool | None = None
    invitationOnly: bool | None = None
    deprecated: bool | None = None
    instruction: str | None = None
    command: str | None = None
    platform: str | None = None
    stars: int | None = None
    lastActivity: str | None = None
    archived: bool | None = None
    children: list["ArfNode"] | None = None

    def get_type(self) -> str:
        if self.type:
            return self.type
        return "folder" if self.children else "url"

def node_key(name: str, parent_id: int | None, url: str | None, by_url: bool) -> tuple:
    """How a node is matched to its row: (name, parent), plus url when siblings share the name.

    Two sites can share a name in one folder (e.g. "SunCalc" at .net and
    .org); keying them by URL keeps both. A node with a unique name matches
    the row with its URL if there is one, else falls back to its name alone,
    so a changed URL updates it in place.
    """
    return (name, parent_id, url) if by_url else (name, parent_id)


def duplicate_names(level: list[tuple[int | None, "ArfNode"]]) -> set[tuple[int | None, str]]:
    """(parent_id, name) pairs that occur more than once in ``level``."""
    seen: set[tuple[int | None, str]] = set()
    duplicated: set[tuple[int | None, str]] = set()
    for parent_id, node in level:
        pair = (parent_id, node.name)
        if pair in seen:
            duplicated.add(pair)
        seen.add(pair)
    return duplicated


def run_etl(source: str):
    print(f"Starting ETL process from {source}")
    
    if source.startswith(("http://", "https://")):
        import httpx
        print(f"Downloading {source}...")
        # The full catalog is tens of MB: allow time for it.
        response = httpx.get(source, timeout=120.0)
        response.raise_for_status()
        data = response.json()
    else:
        if not os.path.exists(source):
            raise FileNotFoundError(f"INVALID_INPUT: file {source} not found")
        with open(source, "r", encoding="utf-8") as f:
            data = json.load(f)
        
    try:
        if isinstance(data, list):
            roots = [ArfNode(**n) for n in data]
        else:
            roots = [ArfNode(**data)]
    except ValidationError as e:
        print(f"Validation error: {e}")
        raise
        
    with get_db_connection() as conn, conn.cursor() as cur:
        # Process the tree level by level so each level is one batch of
        # updates and inserts. current_level holds (parent_id, node) pairs.
        current_level: list[tuple[int | None, ArfNode]] = [(None, root) for root in roots]

        while current_level:
            parent_ids = list({p_id for p_id, _ in current_level})
            existing_nodes = []
            if None in parent_ids:
                cur.execute('SELECT id, name, "parentId", url FROM "Node" WHERE "parentId" IS NULL')
                existing_nodes += cur.fetchall()
            other_parents = [p for p in parent_ids if p is not None]
            if other_parents:
                cur.execute(
                    'SELECT id, name, "parentId", url FROM "Node" WHERE "parentId" = ANY(%s)',
                    (other_parents,),
                )
                existing_nodes += cur.fetchall()
            # Oldest row first, so a lookup that several rows satisfy always
            # lands on the same one.
            existing_nodes.sort()
            by_url: dict[tuple, int] = {}
            by_name: dict[tuple, int] = {}
            for node_id, name, parent_id, url in existing_nodes:
                by_url.setdefault(node_key(name, parent_id, url, True), node_id)
                by_name.setdefault(node_key(name, parent_id, url, False), node_id)

            duplicated = duplicate_names(current_level)
            keys: list[tuple] = []
            matched: dict[tuple, int] = {}  # node key -> existing row id
            updates: dict[int, tuple] = {}  # node id -> params; a later duplicate wins
            inserts: dict[tuple, tuple] = {}  # node key -> row; a later duplicate wins
            for parent_id, node in current_level:
                is_duplicated = (parent_id, node.name) in duplicated
                key = node_key(node.name, parent_id, node.url, is_duplicated)
                keys.append(key)
                # A row with the same URL is this node even when the name is
                # unique here: the folder may still hold a same-named row that
                # a removed sibling left behind, and that one must stay as it is.
                existing_id = by_url.get(node_key(node.name, parent_id, node.url, True))
                if existing_id is None and not is_duplicated:
                    existing_id = by_name.get(key)
                params = (
                    node.get_type(), node.url, node.description, node.status, node.pricing,
                    node.bestFor, node.input, node.output, node.opsec, node.opsecNote,
                    node.localInstall, node.googleDork, node.registration, node.editUrl,
                    node.api, node.invitationOnly, node.deprecated,
                    node.instruction, node.command, node.platform, node.stars,
                    node.lastActivity, node.archived,
                )
                if existing_id is not None:
                    matched[key] = existing_id
                    updates[existing_id] = params
                else:
                    inserts[key] = (node.name, parent_id, *params, datetime.now(UTC))

            if updates:
                cur.executemany('''
                    UPDATE "Node"
                    SET type = %s, url = %s, description = %s, status = %s, pricing = %s,
                        "bestFor" = %s, input = %s, output = %s, opsec = %s, "opsecNote" = %s,
                        "localInstall" = %s, "googleDork" = %s, registration = %s, "editUrl" = %s,
                        api = %s, "invitationOnly" = %s, deprecated = %s,
                        instruction = COALESCE(%s, instruction), command = COALESCE(%s, command),
                        platform = COALESCE(%s, platform), stars = COALESCE(%s, stars),
                        "lastActivity" = COALESCE(%s, "lastActivity"), archived = COALESCE(%s, archived)
                    WHERE id = %s
                ''', [(*params, node_id) for node_id, params in updates.items()])

            node_ids = dict(matched)
            if inserts:
                cur.executemany('''
                    INSERT INTO "Node" (
                        name, "parentId", type, url, description, status, pricing,
                        "bestFor", input, output, opsec, "opsecNote",
                        "localInstall", "googleDork", registration, "editUrl",
                        api, "invitationOnly", deprecated,
                        instruction, command, platform, stars, "lastActivity", archived,
                        "createdAt"
                    ) VALUES (
                        %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s,
                        %s, %s, %s, %s, %s, %s, %s
                    ) RETURNING id
                ''', list(inserts.values()), returning=True)
                # executemany(returning=True) gives one result set per inserted
                # row, in the order of the rows; walk all of them.
                inserted_keys = iter(inserts)
                while True:
                    for (node_id,) in cur.fetchall():
                        node_ids[next(inserted_keys)] = node_id
                    if not cur.nextset():
                        break

            current_level = [
                (node_ids[key], child)
                for key, (_, node) in zip(keys, current_level, strict=True)
                for child in node.children or []
            ]

        # Commit the transaction once the entire tree is processed
        conn.commit()

    print("ETL process completed successfully.")

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Ingest arf.json into PostgreSQL")
    parser.add_argument("--file", default="https://raw.githubusercontent.com/lockfale/OSINT-Framework/master/public/arf.json", help="Path or URL to arf.json")
    args = parser.parse_args()
    
    target = args.file
    if not target.startswith(("http://", "https://")):
        script_dir = os.path.dirname(os.path.abspath(__file__))
        target = os.path.abspath(os.path.join(script_dir, args.file))
    
    run_etl(target)
