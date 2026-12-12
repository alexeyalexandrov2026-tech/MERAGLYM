/**
 * Brings the desktop app's user database up to the schema of the seed database
 * that ships with the installed version.
 *
 * The user's database is copied from the seed (resources/app.db, built from
 * prisma/schema.sqlite.prisma by `npm run build:seeddb`) on first launch and
 * kept from then on, so it holds the schema of whichever version first ran.
 * On every start, `prepareUserDatabase` compares the two schemas and changes
 * the user's file to match the seed, keeping its rows:
 *
 *  - a table the seed has and the user's file lacks is created;
 *  - a table whose definition differs is rebuilt from the seed's definition
 *    (create `new_<T>`, copy the columns both versions share, drop `<T>`,
 *    rename), the same steps `prisma migrate` generates for SQLite;
 *  - indexes are dropped and created to match the seed;
 *  - tables only the user's file has are left alone.
 *
 * Everything runs in one transaction, after a copy of the file is written
 * next to it. If any step fails (for example a new NOT NULL column without a
 * default, or a new unique index that existing rows violate), nothing is
 * changed and the error is thrown. Such schema changes need a default or a
 * data fix in the seed's definition before they can reach existing installs.
 *
 * The seed is the only source of truth, so no separate SQLite migration
 * history has to be kept in step with prisma/schema.sqlite.prisma.
 *
 * This file has no dependency on the SQLite driver: the caller passes the
 * better-sqlite3 constructor, or a function that loads it (electron/main.ts loads it from the Next.js
 * standalone bundle, tests from the repository's node_modules).
 */
import fs from "node:fs";
import path from "node:path";

/** The part of a better-sqlite3 `Statement` used here. */
export interface SqliteStatement {
  all(...params: unknown[]): unknown[];
  get(...params: unknown[]): unknown;
  run(...params: unknown[]): unknown;
}

/** The part of a better-sqlite3 `Database` used here. */
export interface SqliteDatabase {
  exec(sql: string): unknown;
  prepare(sql: string): SqliteStatement;
  close(): unknown;
}

/** The better-sqlite3 constructor (`require("better-sqlite3")`). */
export type SqliteConstructor = new (
  filename: string,
  options?: { readonly?: boolean; fileMustExist?: boolean },
) => SqliteDatabase;

interface SchemaObject {
  type: "table" | "index";
  name: string;
  tblName: string;
  sql: string;
}

interface Schema {
  tables: Map<string, SchemaObject>;
  indexes: Map<string, SchemaObject>;
}

export interface UpgradePlan {
  createTables: string[];
  rebuildTables: string[];
  dropIndexes: string[];
  createIndexes: string[];
}

export interface UpgradeResult extends UpgradePlan {
  /** Copy of the user's file taken before the change; absent when nothing changed. */
  backupPath?: string;
}

export type PrepareResult =
  | { action: "copied-seed" }
  | { action: "no-seed" }
  | ({ action: "upgraded" | "up-to-date" } & UpgradeResult);

/** Double-quotes an SQLite identifier. */
function quoteId(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

/**
 * Formatting-insensitive form of a CREATE statement, so that a whitespace
 * change between Prisma versions does not cause a rebuild.
 */
export function normalizeSql(sql: string): string {
  return sql
    .replace(/\s+/g, " ")
    .replace(/\s*([(),])\s*/g, "$1")
    .trim();
}

function readSchema(db: SqliteDatabase): Schema {
  const rows = db
    .prepare(
      "SELECT type, name, tbl_name AS tblName, sql FROM sqlite_master " +
        "WHERE type IN ('table', 'index') AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' " +
        "AND sql IS NOT NULL",
    )
    .all() as SchemaObject[];
  const schema: Schema = { tables: new Map(), indexes: new Map() };
  for (const row of rows) {
    (row.type === "table" ? schema.tables : schema.indexes).set(row.name, row);
  }
  return schema;
}

/** What has to change in `user` for it to match `seed`. */
function planFromSchemas(seed: Schema, user: Schema): UpgradePlan {
  const createTables: string[] = [];
  const rebuildTables: string[] = [];
  for (const [name, table] of seed.tables) {
    const current = user.tables.get(name);
    if (!current) createTables.push(name);
    else if (normalizeSql(current.sql) !== normalizeSql(table.sql)) rebuildTables.push(name);
  }
  const replaced = new Set([...createTables, ...rebuildTables]);

  // Indexes on a rebuilt table disappear with the old table; others are
  // dropped when the seed no longer has them or defines them differently.
  const dropIndexes: string[] = [];
  for (const [name, index] of user.indexes) {
    const wanted = seed.indexes.get(name);
    if (wanted) {
      if (normalizeSql(wanted.sql) !== normalizeSql(index.sql)) dropIndexes.push(name);
    } else if (seed.tables.has(index.tblName) && !replaced.has(index.tblName)) {
      dropIndexes.push(name);
    }
  }
  const dropped = new Set(dropIndexes);

  const createIndexes: string[] = [];
  for (const [name, index] of seed.indexes) {
    if (!user.indexes.has(name) || dropped.has(name) || replaced.has(index.tblName)) {
      createIndexes.push(name);
    }
  }
  return { createTables, rebuildTables, dropIndexes, createIndexes };
}

function isEmptyPlan(plan: UpgradePlan): boolean {
  return (
    plan.createTables.length === 0 &&
    plan.rebuildTables.length === 0 &&
    plan.dropIndexes.length === 0 &&
    plan.createIndexes.length === 0
  );
}

function columnNames(db: SqliteDatabase, table: string): string[] {
  const rows = db.prepare(`PRAGMA table_info(${quoteId(table)})`).all() as { name: string }[];
  return rows.map((r) => r.name);
}

/** The seed's CREATE TABLE statement with the table renamed to `newName`. */
function renameCreateTable(sql: string, table: string, newName: string): string {
  const head = /^\s*CREATE\s+TABLE\s+(?:"((?:[^"]|"")+)"|`([^`]+)`|\[([^\]]+)\]|([A-Za-z_][\w$]*))/i;
  const match = head.exec(sql);
  const found = match && (match[1]?.replace(/""/g, '"') ?? match[2] ?? match[3] ?? match[4]);
  if (!match || found !== table) {
    throw new Error(`Unexpected definition for table ${table}: ${sql.slice(0, 80)}`);
  }
  return `CREATE TABLE ${quoteId(newName)}${sql.slice(match[0].length)}`;
}

/**
 * Rebuilds `table` from the seed's definition, copying the columns both
 * definitions share. Must run with foreign keys off, inside a transaction.
 */
function rebuildTable(db: SqliteDatabase, table: string, seedSql: string): void {
  const temp = `new_${table}`;
  db.exec(`DROP TABLE IF EXISTS ${quoteId(temp)}`);
  db.exec(renameCreateTable(seedSql, table, temp));

  const oldColumns = new Set(columnNames(db, table));
  const shared = columnNames(db, temp).filter((c) => oldColumns.has(c));
  if (shared.length > 0) {
    const cols = shared.map(quoteId).join(", ");
    db.exec(`INSERT INTO ${quoteId(temp)} (${cols}) SELECT ${cols} FROM ${quoteId(table)}`);
  }

  // Keep the AUTOINCREMENT counter, so ids of deleted rows are not reused.
  const hasSequence = db
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sqlite_sequence'")
    .get();
  const oldSeq = hasSequence
    ? (db.prepare("SELECT seq FROM sqlite_sequence WHERE name = ?").get(table) as
        | { seq: number }
        | undefined)
    : undefined;

  db.exec(`DROP TABLE ${quoteId(table)}`);
  db.exec(`ALTER TABLE ${quoteId(temp)} RENAME TO ${quoteId(table)}`);

  if (oldSeq) {
    const now = db.prepare("SELECT seq FROM sqlite_sequence WHERE name = ?").get(table) as
      | { seq: number }
      | undefined;
    if (!now) {
      db.prepare("INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)").run(table, oldSeq.seq);
    } else if (now.seq < oldSeq.seq) {
      db.prepare("UPDATE sqlite_sequence SET seq = ? WHERE name = ?").run(oldSeq.seq, table);
    }
  }
}

function backupName(userPath: string): string {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  return `${userPath}.before-upgrade-${stamp}.bak`;
}

/**
 * Changes the database at `userPath` to the schema of the database at
 * `seedPath`, keeping its rows. Writes a backup copy first when there is
 * anything to change. Throws, leaving the file unchanged, if a step fails.
 */
export function upgradeDatabase(
  Database: SqliteConstructor,
  userPath: string,
  seedPath: string,
): UpgradeResult {
  const seedDb = new Database(seedPath, { readonly: true, fileMustExist: true });
  let seed: Schema;
  try {
    seed = readSchema(seedDb);
  } finally {
    seedDb.close();
  }

  const db = new Database(userPath, { fileMustExist: true });
  try {
    const plan = planFromSchemas(seed, readSchema(db));
    if (isEmptyPlan(plan)) return plan;

    const backupPath = backupName(userPath);
    fs.rmSync(backupPath, { force: true });
    // A consistent copy even if the file still has a journal to roll back.
    db.prepare("VACUUM INTO ?").run(backupPath);

    // Foreign keys cannot be switched inside a transaction; with them on,
    // dropping a referenced table would delete or block the referencing rows.
    db.exec("PRAGMA foreign_keys = OFF");
    db.exec("BEGIN IMMEDIATE");
    try {
      for (const name of plan.dropIndexes) db.exec(`DROP INDEX IF EXISTS ${quoteId(name)}`);
      for (const name of plan.createTables) db.exec(seed.tables.get(name)!.sql);
      for (const name of plan.rebuildTables) rebuildTable(db, name, seed.tables.get(name)!.sql);
      for (const name of plan.createIndexes) db.exec(seed.indexes.get(name)!.sql);

      const violations = db.prepare("PRAGMA foreign_key_check").all() as { table: string }[];
      if (violations.length > 0) {
        const tables = [...new Set(violations.map((v) => v.table))].join(", ");
        throw new Error(
          `Database upgrade would leave ${violations.length} broken foreign key(s) in: ${tables}`,
        );
      }
      db.exec("COMMIT");
    } catch (err) {
      // SQLite may already have rolled back (e.g. disk full); keep the cause.
      try {
        db.exec("ROLLBACK");
      } catch {
        // No transaction left to roll back.
      }
      throw err;
    } finally {
      db.exec("PRAGMA foreign_keys = ON");
    }
    return { ...plan, backupPath };
  } finally {
    db.close();
  }
}

/**
 * Makes sure the user's database exists and has the seed's schema: copies the
 * seed on first run, otherwise upgrades the existing file in place.
 * `loadDriver` is called only when an existing file has to be checked, so a
 * first run never depends on the native driver loading.
 */
export function prepareUserDatabase(
  loadDriver: () => SqliteConstructor,
  userPath: string,
  seedPath: string,
): PrepareResult {
  if (!fs.existsSync(seedPath)) {
    // No seed ships: better-sqlite3 creates an empty file on first use and
    // the app's "refresh sources" action can populate it.
    return { action: "no-seed" };
  }
  if (!fs.existsSync(userPath)) {
    fs.mkdirSync(path.dirname(userPath), { recursive: true });
    fs.copyFileSync(seedPath, userPath);
    return { action: "copied-seed" };
  }
  const result = upgradeDatabase(loadDriver(), userPath, seedPath);
  return { action: result.backupPath ? "upgraded" : "up-to-date", ...result };
}
