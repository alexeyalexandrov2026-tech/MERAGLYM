import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ingestArf, type ArfNode, type PrismaNodeClient } from "../src/lib/etl/ingestArf";

type Row = { id: number; name: string; parentId: number | null; url: string | null };

/** An in-memory Node table with the findFirst semantics ingestArf relies on. */
function fakeClient(): { client: PrismaNodeClient; rows: Row[] } {
  const rows: Row[] = [];
  const client: PrismaNodeClient = {
    node: {
      async findFirst({ where }) {
        const row = rows.find(
          (r) =>
            r.name === where.name &&
            r.parentId === where.parentId &&
            (!("url" in where) || r.url === where.url),
        );
        return row ? { id: row.id } : null;
      },
      async create({ data }) {
        const row = { id: rows.length + 1, name: data.name, parentId: data.parentId, url: data.url };
        rows.push(row);
        return { id: row.id };
      },
      async update({ where, data }) {
        const row = rows.find((r) => r.id === where.id);
        if (!row) throw new Error(`no row ${where.id}`);
        row.name = data.name;
        row.url = data.url;
        return { id: row.id };
      },
    },
  };
  return { client, rows };
}

function writeTree(tree: ArfNode): string {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "arf-")), "arf.json");
  writeFileSync(file, JSON.stringify(tree));
  return file;
}

const tree: ArfNode = {
  name: "Root",
  children: [
    {
      name: "Geo",
      children: [
        { name: "SunCalc", url: "https://suncalc.net/" },
        { name: "SunCalc", url: "https://suncalc.org/" },
        { name: "Maps", url: "https://maps.example/" },
      ],
    },
  ],
};

test("siblings that share a name but not a URL become separate nodes", async () => {
  const { client, rows } = fakeClient();
  const first = await ingestArf(client, { source: writeTree(tree) });
  assert.deepEqual(first, { inserted: 5, updated: 0, total: 5 });
  assert.deepEqual(
    rows.filter((r) => r.name === "SunCalc").map((r) => r.url).sort(),
    ["https://suncalc.net/", "https://suncalc.org/"],
  );

  // Re-running changes nothing: each SunCalc still finds its own row.
  const second = await ingestArf(client, { source: writeTree(tree) });
  assert.deepEqual(second, { inserted: 0, updated: 5, total: 5 });
  assert.equal(rows.length, 5);
  assert.deepEqual(
    rows.filter((r) => r.name === "SunCalc").map((r) => r.url).sort(),
    ["https://suncalc.net/", "https://suncalc.org/"],
  );
});

test("a node with a unique name keeps its row when its URL changes", async () => {
  const { client, rows } = fakeClient();
  await ingestArf(client, { source: writeTree(tree) });
  const before = rows.find((r) => r.name === "Maps")!;

  const moved = structuredClone(tree);
  moved.children![0].children![2].url = "https://maps.example/new";
  const result = await ingestArf(client, { source: writeTree(moved) });

  assert.equal(result.inserted, 0);
  assert.equal(rows.length, 5);
  const after = rows.find((r) => r.name === "Maps")!;
  assert.equal(after.id, before.id);
  assert.equal(after.url, "https://maps.example/new");
});

test("once a same-named sibling is gone, the one left keeps to its own row", async () => {
  const { client, rows } = fakeClient();
  await ingestArf(client, { source: writeTree(tree) });
  const ids = Object.fromEntries(rows.filter((r) => r.name === "SunCalc").map((r) => [r.url, r.id]));

  const pruned = structuredClone(tree);
  pruned.children![0].children!.splice(0, 1); // drop SunCalc .net
  for (let run = 0; run < 2; run++) {
    const result = await ingestArf(client, { source: writeTree(pruned) });
    assert.equal(result.inserted, 0);
    assert.deepEqual(
      rows.filter((r) => r.name === "SunCalc").map((r) => [r.id, r.url]),
      [
        [ids["https://suncalc.net/"], "https://suncalc.net/"],
        [ids["https://suncalc.org/"], "https://suncalc.org/"],
      ],
    );
  }
});

test("an exact duplicate (same name and URL) stays one node", async () => {
  const { client, rows } = fakeClient();
  const dup: ArfNode = {
    name: "Root",
    children: [
      { name: "OSM", url: "https://www.openstreetmap.org/" },
      { name: "OSM", url: "https://www.openstreetmap.org/" },
    ],
  };
  await ingestArf(client, { source: writeTree(dup) });
  assert.equal(rows.filter((r) => r.name === "OSM").length, 1);
});
