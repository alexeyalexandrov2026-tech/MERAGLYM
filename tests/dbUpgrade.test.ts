import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { Prisma, PrismaClient } from "../src/generated/prisma-sqlite";
import {
  normalizeSql,
  prepareUserDatabase,
  type SqliteConstructor,
} from "../electron/dbUpgrade";

// The repository has no type declarations for better-sqlite3; the interface
// electron/dbUpgrade.ts declares covers what this test uses.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const Database = require("better-sqlite3") as SqliteConstructor;
const loadDriver = () => Database;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meraglym-dbupgrade-"));
after(() => fs.rmSync(dir, { recursive: true, force: true }));

let fileCounter = 0;
function tempFile(name: string): string {
  return path.join(dir, `${++fileCounter}-${name}`);
}

function makeDb(sql: string, name: string): string {
  const file = tempFile(name);
  const db = new Database(file);
  db.exec(sql);
  db.close();
  return file;
}

/** Tables and indexes of a database file, formatting-insensitive. */
function schemaOf(file: string): Record<string, string> {
  const db = new Database(file, { readonly: true });
  const rows = db
    .prepare(
      "SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND sql IS NOT NULL",
    )
    .all() as { type: string; name: string; sql: string }[];
  db.close();
  return Object.fromEntries(rows.map((r) => [`${r.type} ${r.name}`, normalizeSql(r.sql)]));
}

function backupsOf(file: string): string[] {
  return fs
    .readdirSync(path.dirname(file))
    .filter((f) => f.startsWith(`${path.basename(file)}.before-upgrade-`));
}

/** The DDL that `npm run build:seeddb` puts in a fresh seed for the current schema. */
function currentSeedSql(): string {
  const prismaCli = path.join(process.cwd(), "node_modules", "prisma", "build", "index.js");
  return execFileSync(
    process.execPath,
    [
      prismaCli,
      "migrate",
      "diff",
      "--from-empty",
      "--to-schema",
      "prisma/schema.sqlite.prisma",
      "--script",
    ],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
}

const oldSql = fs.readFileSync(path.join(__dirname, "fixtures", "desktop-db-0.1.5.sql"), "utf8");

test("a database created by 0.1.5 gets the current schema and keeps its rows", async () => {
  const seed = makeDb(currentSeedSql(), "seed.db");
  const user = makeDb(oldSql, "meraglym.db");

  const db = new Database(user);
  db.exec(`
    INSERT INTO "Node" ("id", "parentId", "name", "type") VALUES (1, NULL, 'Root', 'folder');
    INSERT INTO "Node" ("id", "parentId", "name", "type", "url") VALUES (2, 1, 'Tool', 'url', 'https://example.org/');
    INSERT INTO "Job" ("id", "type", "status", "payload", "updatedAt") VALUES (7, 'email_holehe', 'COMPLETED', '{"q":1}', 0);
    INSERT INTO "Source" ("id", "name", "updatedAt") VALUES (1, 'email_holehe', 0);
    INSERT INTO "Entity" ("id", "type", "value", "updatedAt") VALUES (1, 'Email', 'a@example.org', 0);
    INSERT INTO "Observation" ("entityId", "sourceId", "payload") VALUES (1, 1, '{"job_id":7}');
  `);
  db.close();
  const oldSchema = schemaOf(user);
  assert.equal(oldSchema["table AdminAuthThrottle"], undefined);

  const result = prepareUserDatabase(loadDriver, user, seed);
  assert.equal(result.action, "upgraded");
  assert.ok("createTables" in result && result.createTables.includes("AdminAuthThrottle"));
  assert.deepEqual(schemaOf(user), schemaOf(seed));

  // The backup is the file as it was.
  assert.ok("backupPath" in result && result.backupPath);
  assert.deepEqual(schemaOf(result.backupPath), oldSchema);

  // Every model the app uses can be queried through the app's own client.
  // src/types/prisma-sqlite.d.ts stands in for the adapter's types in the
  // root type check, hence the cast.
  const adapter = new PrismaBetterSqlite3({ url: `file:${user}` }) as unknown as NonNullable<
    Prisma.PrismaClientOptions["adapter"]
  >;
  const prisma = new PrismaClient({ adapter });
  try {
    for (const model of Object.values(Prisma.ModelName)) {
      const delegate = (prisma as unknown as Record<string, { count(): Promise<number> }>)[
        model.charAt(0).toLowerCase() + model.slice(1)
      ];
      await delegate.count();
    }
    await prisma.adminAuthThrottle.create({
      data: { key: "global:1", count: 1, expiresAt: new Date(Date.now() + 60_000) },
    });
    assert.equal(await prisma.adminAuthThrottle.count(), 1);

    const nodes = await prisma.node.findMany({ orderBy: { id: "asc" } });
    assert.deepEqual(
      nodes.map((n) => [n.id, n.parentId, n.name, n.url]),
      [
        [1, null, "Root", null],
        [2, 1, "Tool", "https://example.org/"],
      ],
    );
    const job = await prisma.job.findUniqueOrThrow({ where: { id: 7 } });
    assert.equal(job.status, "COMPLETED");
    assert.deepEqual(job.payload, { q: 1 });
    const obs = await prisma.observation.findFirstOrThrow({ include: { originSource: true } });
    assert.equal(obs.originSource?.name, "email_holehe");
  } finally {
    await prisma.$disconnect();
  }

  // A second start changes nothing and writes no further backup.
  const again = prepareUserDatabase(loadDriver, user, seed);
  assert.equal(again.action, "up-to-date");
  assert.equal(backupsOf(user).length, 1);
});

test("the first run copies the seed without loading the driver", () => {
  const seed = makeDb(oldSql, "seed.db");
  const user = path.join(dir, "fresh", "meraglym.db");
  const result = prepareUserDatabase(
    () => {
      throw new Error("driver must not be loaded");
    },
    user,
    seed,
  );
  assert.equal(result.action, "copied-seed");
  assert.deepEqual(schemaOf(user), schemaOf(seed));
});

test("without a seed the user's file is left alone", () => {
  const user = makeDb(oldSql, "meraglym.db");
  const result = prepareUserDatabase(loadDriver, user, path.join(dir, "missing.db"));
  assert.equal(result.action, "no-seed");
});

// Two versions of a small schema: the newer one adds columns (one a foreign
// key to a new table), drops one index and adds another — the kind of change
// Job.caseId / Job.createdById make.
const v1 = `
  CREATE TABLE "Parent" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL
  );
  CREATE TABLE "Child" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "parentId" INTEGER NOT NULL,
    "note" TEXT,
    CONSTRAINT "Child_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Parent" ("id") ON DELETE CASCADE ON UPDATE CASCADE
  );
  CREATE INDEX "Child_note_idx" ON "Child"("note");
`;
const v2 = `
  CREATE TABLE "Case" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "title" TEXT NOT NULL
  );
  CREATE TABLE "Parent" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'plain',
    "caseId" INTEGER,
    CONSTRAINT "Parent_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "Case" ("id") ON DELETE SET NULL ON UPDATE CASCADE
  );
  CREATE TABLE "Child" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "parentId" INTEGER NOT NULL,
    "note" TEXT,
    CONSTRAINT "Child_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Parent" ("id") ON DELETE CASCADE ON UPDATE CASCADE
  );
  CREATE INDEX "Parent_caseId_idx" ON "Parent"("caseId");
`;

function v1WithRows(): string {
  const user = makeDb(v1, "meraglym.db");
  const db = new Database(user);
  db.exec(`
    CREATE TABLE "Scratch" ("x" TEXT);
    INSERT INTO "Scratch" VALUES ('kept');
    INSERT INTO "Parent" ("name") VALUES ('a'), ('b'), ('c');
    DELETE FROM "Parent" WHERE "id" = 3;
    INSERT INTO "Child" ("parentId", "note") VALUES (1, 'x'), (2, 'y'), (2, 'z');
  `);
  db.close();
  return user;
}

test("a changed table is rebuilt in place, keeping rows, references and the id counter", () => {
  const seed = makeDb(v2, "seed.db");
  const user = v1WithRows();

  const result = prepareUserDatabase(loadDriver, user, seed);
  assert.equal(result.action, "upgraded");
  assert.ok("rebuildTables" in result);
  assert.deepEqual(result.createTables, ["Case"]);
  assert.deepEqual(result.rebuildTables, ["Parent"]);
  assert.deepEqual(result.dropIndexes, ["Child_note_idx"]);
  assert.deepEqual(result.createIndexes, ["Parent_caseId_idx"]);

  // Same schema as the seed, plus the table only the user's file had.
  const { "table Scratch": scratch, ...rest } = schemaOf(user);
  assert.ok(scratch);
  assert.deepEqual(rest, schemaOf(seed));

  const db = new Database(user);
  try {
    assert.deepEqual(db.prepare('SELECT "id", "name", "kind", "caseId" FROM "Parent" ORDER BY "id"').all(), [
      { id: 1, name: "a", kind: "plain", caseId: null },
      { id: 2, name: "b", kind: "plain", caseId: null },
    ]);
    // Dropping the old Parent did not cascade to its children.
    assert.equal((db.prepare('SELECT count(*) AS n FROM "Child"').get() as { n: number }).n, 3);
    assert.deepEqual(db.prepare('SELECT "x" FROM "Scratch"').all(), [{ x: "kept" }]);
    assert.equal((db.prepare("PRAGMA foreign_keys").get() as { foreign_keys: number }).foreign_keys, 1);

    // Ids of deleted rows are not handed out again.
    db.prepare('INSERT INTO "Parent" ("name") VALUES (?)').run("d");
    assert.equal((db.prepare('SELECT max("id") AS id FROM "Parent"').get() as { id: number }).id, 4);

    // Child's foreign key still points at the rebuilt Parent, and the new one works.
    assert.throws(() => db.prepare('INSERT INTO "Child" ("parentId") VALUES (99)').run(), /FOREIGN KEY/);
    db.prepare('INSERT INTO "Case" ("title") VALUES (?)').run("case");
    db.prepare('UPDATE "Parent" SET "caseId" = 1 WHERE "id" = 1').run();
    assert.throws(() => db.prepare('UPDATE "Parent" SET "caseId" = 42 WHERE "id" = 2').run(), /FOREIGN KEY/);
    db.prepare('DELETE FROM "Parent" WHERE "id" = 2').run();
    assert.equal((db.prepare('SELECT count(*) AS n FROM "Child"').get() as { n: number }).n, 1);
  } finally {
    db.close();
  }
});

test("a change existing rows cannot satisfy leaves the file unchanged", () => {
  const seed = makeDb(
    v1.replace('"name" TEXT NOT NULL', '"name" TEXT NOT NULL,\n    "owner" TEXT NOT NULL'),
    "seed.db",
  );
  const user = v1WithRows();
  const before = schemaOf(user);

  assert.throws(() => prepareUserDatabase(loadDriver, user, seed), /NOT NULL/);

  assert.deepEqual(schemaOf(user), before);
  const db = new Database(user, { readonly: true });
  assert.equal((db.prepare('SELECT count(*) AS n FROM "Parent"').get() as { n: number }).n, 2);
  assert.equal((db.prepare('SELECT count(*) AS n FROM "Child"').get() as { n: number }).n, 3);
  db.close();
  assert.equal(backupsOf(user).length, 1);
});
