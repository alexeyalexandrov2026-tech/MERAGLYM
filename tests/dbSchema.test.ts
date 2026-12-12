import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { backupPath, syncSchema, type OpenDatabase, type SqliteDatabase } from "../electron/dbSchema";

// better-sqlite3 is an optional dependency (desktop only) and ships no types,
// so load it at runtime and skip these tests where it is not installed.
type DatabaseClass = new (...args: Parameters<OpenDatabase>) => SqliteDatabase;
let LoadedDatabase: DatabaseClass | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  LoadedDatabase = require("better-sqlite3") as DatabaseClass;
} catch {
  LoadedDatabase = null;
}
const Database = LoadedDatabase as DatabaseClass;
const skip = LoadedDatabase === null ? "better-sqlite3 is not installed" : false;

const open: OpenDatabase = (file, options) => new Database(file, options);

function dbFile(dir: string, name: string, sql: string): string {
  const file = path.join(dir, name);
  const db = new Database(file);
  db.exec(sql);
  db.close();
  return file;
}

function rows(file: string, sql: string): unknown[] {
  const db = new Database(file, { readonly: true });
  try {
    return db.prepare(sql).all();
  } finally {
    db.close();
  }
}

// Version 1: what the user installed. Version 2: one more column and one more table.
const V1 = `
  CREATE TABLE "Node" (id INTEGER PRIMARY KEY, name TEXT NOT NULL, url TEXT);
  CREATE INDEX "Node_name_idx" ON "Node"(name);
`;
const V2 = `
  CREATE TABLE "Node" (id INTEGER PRIMARY KEY, name TEXT NOT NULL, url TEXT, status TEXT DEFAULT 'up');
  CREATE INDEX "Node_name_idx" ON "Node"(name);
  CREATE TABLE "Case" (id INTEGER PRIMARY KEY, title TEXT NOT NULL);
  INSERT INTO "Node" (name, url) VALUES ('Seed site', 'https://seed.example/');
  INSERT INTO "Case" (title) VALUES ('Seed case');
`;

test("a database on this version's schema is left as it is", { skip }, () => {
  const dir = mkdtempSync(path.join(tmpdir(), "dbschema-"));
  const seed = dbFile(dir, "seed.db", V1);
  const user = dbFile(dir, "user.db", `${V1} INSERT INTO "Node" (name) VALUES ('Mine');`);
  assert.deepEqual(syncSchema(open, user, seed), { status: "current" });
  assert.equal(existsSync(backupPath(user)), false);
  assert.deepEqual(rows(user, 'SELECT name FROM "Node"'), [{ name: "Mine" }]);
});

test("an older database gets the new schema and keeps the user's rows", { skip }, () => {
  const dir = mkdtempSync(path.join(tmpdir(), "dbschema-"));
  const seed = dbFile(dir, "seed.db", V2);
  const user = dbFile(
    dir,
    "user.db",
    `${V1} INSERT INTO "Node" (id, name, url) VALUES (7, 'Mine', 'https://mine.example/'), (9, 'Also mine', NULL);`,
  );

  const result = syncSchema(open, user, seed);
  assert.deepEqual(result, { status: "migrated", backup: backupPath(user) });

  // The user's rows replace the seed's in tables both versions have; the new
  // column gets its default; the new table keeps its seed rows.
  assert.deepEqual(rows(user, 'SELECT id, name, url, status FROM "Node" ORDER BY id'), [
    { id: 7, name: "Mine", url: "https://mine.example/", status: "up" },
    { id: 9, name: "Also mine", url: null, status: "up" },
  ]);
  assert.deepEqual(rows(user, 'SELECT title FROM "Case"'), [{ title: "Seed case" }]);
  // The schema now matches, so the next start leaves it alone.
  assert.deepEqual(syncSchema(open, user, seed), { status: "current" });
  // The previous file is kept untouched.
  assert.deepEqual(rows(backupPath(user), 'SELECT name FROM "Node" ORDER BY id'), [
    { name: "Mine" },
    { name: "Also mine" },
  ]);
});

test("rows that do not fit the new schema: start from the seed, keep the old file", { skip }, () => {
  const dir = mkdtempSync(path.join(tmpdir(), "dbschema-"));
  // Version 2 adds a required column with no default, which old rows cannot fill.
  const seed = dbFile(
    dir,
    "seed.db",
    `CREATE TABLE "Node" (id INTEGER PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL);
     INSERT INTO "Node" (name, kind) VALUES ('Seed site', 'url');`,
  );
  const user = dbFile(dir, "user.db", `${V1} INSERT INTO "Node" (name) VALUES ('Mine');`);

  const result = syncSchema(open, user, seed);
  assert.equal(result.status, "reset");
  assert.deepEqual(rows(user, 'SELECT name, kind FROM "Node"'), [{ name: "Seed site", kind: "url" }]);
  assert.deepEqual(rows(backupPath(user), 'SELECT name FROM "Node"'), [{ name: "Mine" }]);
});

test("no user database yet: nothing to do, the caller seeds it", { skip }, () => {
  const dir = mkdtempSync(path.join(tmpdir(), "dbschema-"));
  const seed = dbFile(dir, "seed.db", V2);
  assert.deepEqual(syncSchema(open, path.join(dir, "missing.db"), seed), { status: "missing" });
});
