import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import Database from 'better-sqlite3';
import { type BetterSQLite3Database, drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import * as schema from './schema.ts';

export type Db = BetterSQLite3Database<typeof schema>;

const migrationsFolder = join(import.meta.dirname, 'migrations');

/**
 * Copies a database that is about to be migrated to `<file>.before-<migration>`, beside it, so a migration that
 * rewrites data can be undone by putting the copy back. A new or up-to-date database gets none.
 */
function backUpBeforeMigrating(sqlite: Database.Database, file: string): void {
  const applied = sqlite.prepare("select 1 from sqlite_master where name = '__drizzle_migrations'").get()
    ? (sqlite.prepare('select max(created_at) as at from __drizzle_migrations').get() as { at: number | null }).at
    : null;
  if (applied === null) return;
  const journal = JSON.parse(readFileSync(join(migrationsFolder, 'meta/_journal.json'), 'utf8')) as {
    entries: { when: number; tag: string }[];
  };
  const latest = journal.entries.at(-1);
  if (!latest || applied >= latest.when) return;
  const copy = `${file}.before-${latest.tag}`;
  if (!existsSync(copy)) sqlite.prepare('vacuum into ?').run(copy);
}

/** Opens (creating if needed) the database and applies pending migrations. Use ':memory:' in tests. */
export function openDb(file: string): Db {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const sqlite = new Database(file);
  sqlite.pragma('journal_mode = WAL');
  // Safe with WAL (a crash can lose the last commits, never corrupt the file) and skips an fsync per
  // commit, which matters because every streamed engine message is its own transaction.
  sqlite.pragma('synchronous = NORMAL');
  if (file !== ':memory:') backUpBeforeMigrating(sqlite, file);
  const db = drizzle(sqlite, { schema });
  // Migrations that rebuild a table drop the old one, which foreign keys would refuse. The pragma has no effect
  // inside the migrator's transaction, so it is turned off around it and the keys are checked afterwards
  // (SQLite's own procedure for changing a table: https://sqlite.org/lang_altertable.html#otheralter).
  sqlite.pragma('foreign_keys = OFF');
  migrate(db, { migrationsFolder });
  const broken = sqlite.pragma('foreign_key_check') as unknown[];
  if (broken.length) throw new Error(`Migration left ${broken.length} broken foreign keys`);
  sqlite.pragma('foreign_keys = ON');
  return db;
}
