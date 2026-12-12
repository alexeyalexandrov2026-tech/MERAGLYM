/**
 * Brings the desktop app's user database up to the schema of the installed
 * version.
 *
 * The installer ships a seed database built from prisma/schema.sqlite.prisma
 * (scripts/build-seeddb.ts), and the first launch copies it to the user's
 * app-data folder. When an update installs a version whose schema differs,
 * the user's copy is rebuilt from the new seed: every table the old database
 * also has gets the old rows back (the columns both versions share), so the
 * user's catalog, jobs and entities survive; tables new in this version keep
 * their seed rows. The old file is kept next to it as a backup.
 *
 * If the old rows do not fit the new schema (say, a new required column with
 * no default), the user's database is replaced by the seed and the old file
 * stays as the backup, so the app still starts and no data is deleted.
 */
import fs from "node:fs";

/** The parts of a better-sqlite3 `Database` this module uses. */
export interface SqliteDatabase {
  prepare(sql: string): { all(...params: unknown[]): unknown[]; run(...params: unknown[]): unknown };
  exec(sql: string): unknown;
  pragma(sql: string): unknown;
  close(): void;
}

export type OpenDatabase = (file: string, options?: { readonly?: boolean; fileMustExist?: boolean }) => SqliteDatabase;

export type SchemaSyncResult =
  | { status: "missing" } // no user database yet: the caller seeds it
  | { status: "current" } // already on this version's schema
  | { status: "migrated"; backup: string } // rebuilt with the user's rows
  | { status: "reset"; backup: string; error: string }; // old rows did not fit: started from the seed

/** Where the database a migration replaced is kept. */
export function backupPath(userDb: string): string {
  return `${userDb}.before-update.bak`;
}

const quote = (name: string): string => `"${name.replace(/"/g, '""')}"`;

/** The schema as comparable lines: one per table and index, whitespace-normalised. */
export function schemaOf(db: SqliteDatabase, schema = "main"): string[] {
  const rows = db
    .prepare(
      `SELECT type, name, sql FROM ${schema}.sqlite_master
       WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY type, name`,
    )
    .all() as { type: string; name: string; sql: string }[];
  return rows.map((r) => `${r.type} ${r.name} ${r.sql.replace(/\s+/g, " ").trim()}`);
}

function columnsOf(db: SqliteDatabase, schema: string, table: string): string[] {
  return (db.prepare(`PRAGMA ${schema}.table_info(${quote(table)})`).all() as { name: string }[]).map(
    (c) => c.name,
  );
}

/** Remove a database file and the WAL/shared-memory files SQLite keeps next to it. */
function removeDatabaseFiles(file: string): void {
  for (const f of [file, `${file}-wal`, `${file}-shm`, `${file}-journal`]) fs.rmSync(f, { force: true });
}

/** Copy the user's rows into `next` (a fresh copy of the seed), table by table. */
function copyUserRows(open: OpenDatabase, next: string, userDb: string): void {
  const db = open(next, { fileMustExist: true });
  try {
    db.pragma("foreign_keys = OFF");
    db.prepare("ATTACH DATABASE ? AS old").run(userDb);
    const tables = (
      db
        .prepare("SELECT name FROM main.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
        .all() as { name: string }[]
    ).map((t) => t.name);
    db.exec("BEGIN");
    try {
      for (const table of tables) {
        const oldColumns = columnsOf(db, "old", table);
        if (oldColumns.length === 0) continue; // new in this version: keep the seed rows
        const shared = columnsOf(db, "main", table).filter((c) => oldColumns.includes(c));
        db.exec(`DELETE FROM main.${quote(table)}`);
        if (shared.length === 0) continue;
        const cols = shared.map(quote).join(", ");
        db.exec(`INSERT INTO main.${quote(table)} (${cols}) SELECT ${cols} FROM old.${quote(table)}`);
      }
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
    db.exec("DETACH DATABASE old");
  } finally {
    db.close();
  }
}

/**
 * Make `userDb` match the schema of `seedDb`, keeping the user's rows.
 * Must run before anything else opens `userDb`.
 */
export function syncSchema(open: OpenDatabase, userDb: string, seedDb: string): SchemaSyncResult {
  if (!fs.existsSync(userDb)) return { status: "missing" };

  const seed = open(seedDb, { readonly: true, fileMustExist: true });
  let wanted: string[];
  try {
    wanted = schemaOf(seed);
  } finally {
    seed.close();
  }

  const user = open(userDb, { fileMustExist: true });
  let current: boolean;
  try {
    // Fold a leftover WAL into the main file, so the file alone holds every row.
    user.pragma("wal_checkpoint(TRUNCATE)");
    const have = schemaOf(user);
    current = have.length === wanted.length && have.every((line, i) => line === wanted[i]);
  } finally {
    user.close();
  }
  if (current) return { status: "current" };

  const next = `${userDb}.next`;
  const backup = backupPath(userDb);
  removeDatabaseFiles(next);
  fs.copyFileSync(seedDb, next);
  let error: string | null = null;
  try {
    copyUserRows(open, next, userDb);
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
    removeDatabaseFiles(next);
    fs.copyFileSync(seedDb, next);
  }

  removeDatabaseFiles(backup);
  fs.renameSync(userDb, backup);
  // Drop the old file's WAL/SHM so SQLite does not replay them onto the new file.
  for (const f of [`${userDb}-wal`, `${userDb}-shm`, `${userDb}-journal`]) fs.rmSync(f, { force: true });
  fs.renameSync(next, userDb);
  return error === null ? { status: "migrated", backup } : { status: "reset", backup, error };
}
