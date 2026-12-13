import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  arfDownloadUrl,
  checkArfSource,
  ingestArf,
  type ArfNode,
  type NodeRow,
  type PrismaNodeClient,
} from "../src/lib/etl/ingestArf";

type Row = NodeRow & { parentId: number | null };

/** An in-memory Node table with the findMany semantics ingestArf relies on. */
function fakeClient(): { client: PrismaNodeClient; rows: Row[]; writes: { n: number } } {
  const rows: Row[] = [];
  const writes = { n: 0 };
  const client: PrismaNodeClient = {
    node: {
      async findMany({ where }) {
        return rows
          .filter((r) => r.parentId === where.parentId)
          .sort((a, b) => a.id - b.id)
          .map((r) => ({ ...r }));
      },
      async create({ data }) {
        writes.n += 1;
        const row = { ...data, id: rows.length + 1 };
        rows.push(row);
        return { id: row.id };
      },
      async update({ where, data }) {
        writes.n += 1;
        const row = rows.find((r) => r.id === where.id);
        if (!row) throw new Error(`no row ${where.id}`);
        Object.assign(row, data);
        return { id: row.id };
      },
    },
  };
  return { client, rows, writes };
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
  const { client, rows, writes } = fakeClient();
  const first = await ingestArf(client, { source: writeTree(tree) });
  assert.deepEqual(first, { inserted: 5, updated: 0, unchanged: 0, total: 5 });
  assert.deepEqual(
    rows.filter((r) => r.name === "SunCalc").map((r) => r.url).sort(),
    ["https://suncalc.net/", "https://suncalc.org/"],
  );

  // Re-running changes nothing: each SunCalc still finds its own row, and
  // rows that are already up to date are not written again.
  writes.n = 0;
  const second = await ingestArf(client, { source: writeTree(tree) });
  assert.deepEqual(second, { inserted: 0, updated: 0, unchanged: 5, total: 5 });
  assert.equal(writes.n, 0);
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

test("a refresh may only download arf.json over https from an allowed host", () => {
  const saved = process.env.ARF_SOURCE_HOSTS;
  delete process.env.ARF_SOURCE_HOSTS;
  try {
    assert.equal(
      checkArfSource("https://raw.githubusercontent.com/lockfale/OSINT-Framework/master/public/arf.json"),
      null,
    );
    for (const bad of [
      "http://raw.githubusercontent.com/arf.json", // not https
      "https://169.254.169.254/latest/meta-data", // cloud metadata address
      "https://localhost/arf.json",
      "https://raw.githubusercontent.com.evil.example/arf.json",
      "https://user:pw@raw.githubusercontent.com/arf.json",
      "https://raw.githubusercontent.com:8443/arf.json",
      "file:///etc/passwd",
      "not a url",
    ]) {
      assert.notEqual(checkArfSource(bad), null, bad);
    }
    process.env.ARF_SOURCE_HOSTS = "mirror.example, raw.githubusercontent.com";
    assert.equal(checkArfSource("https://MIRROR.example/arf.json"), null);
  } finally {
    if (saved === undefined) delete process.env.ARF_SOURCE_HOSTS;
    else process.env.ARF_SOURCE_HOSTS = saved;
  }
});

test("the download URL keeps the allowed host whatever the path says", () => {
  const saved = process.env.ARF_SOURCE_HOSTS;
  delete process.env.ARF_SOURCE_HOSTS;
  try {
    const plain = arfDownloadUrl("https://RAW.githubusercontent.com/lockfale/OSINT-Framework/master/public/arf.json?x=1");
    assert.equal(plain.href, "https://raw.githubusercontent.com/lockfale/OSINT-Framework/master/public/arf.json?x=1");
    const sneaky = arfDownloadUrl("https://raw.githubusercontent.com//evil.example/arf.json");
    assert.equal(sneaky.hostname, "raw.githubusercontent.com");
    assert.throws(() => arfDownloadUrl("https://evil.example/arf.json"), /source host must be one of/);
  } finally {
    if (saved === undefined) delete process.env.ARF_SOURCE_HOSTS;
    else process.env.ARF_SOURCE_HOSTS = saved;
  }
});

test("a source on another host is refused before anything is fetched or written", async () => {
  const { client, rows } = fakeClient();
  await assert.rejects(ingestArf(client, { source: "https://10.0.0.5/arf.json" }), /source host must be one of/);
  assert.equal(rows.length, 0);
});

test("install details (instruction, command, rating) are stored and a change to them is written", async () => {
  const { client, rows, writes } = fakeClient();
  const tool: ArfNode = {
    name: "Sherlock",
    url: "https://github.com/sherlock-project/sherlock",
    instruction: "1. Install it. 2. Run sherlock <username>.",
    command: "pip install sherlock-project",
    platform: "windows,macos,linux",
    stars: 60000,
    lastActivity: "2026-11-30",
    archived: false,
  };
  await ingestArf(client, { source: writeTree({ name: "Root", children: [tool] }) });
  const stored = rows.find((r) => r.name === "Sherlock");
  assert.equal(stored?.command, "pip install sherlock-project");
  assert.equal(stored?.stars, 60000);
  assert.equal(stored?.lastActivity, "2026-11-30");
  assert.equal(stored?.archived, false);

  const before = writes.n;
  const unchanged = await ingestArf(client, { source: writeTree({ name: "Root", children: [tool] }) });
  assert.equal(unchanged.updated, 0);
  assert.equal(writes.n, before);

  const bumped = await ingestArf(client, {
    source: writeTree({ name: "Root", children: [{ ...tool, stars: 61000, archived: true }] }),
  });
  assert.equal(bumped.updated, 1);
  assert.equal(rows.find((r) => r.name === "Sherlock")?.archived, true);
});
