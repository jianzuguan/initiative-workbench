import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import Database from 'better-sqlite3';
import { type BetterSQLite3Database, drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import * as schema from './schema.ts';

export type Db = BetterSQLite3Database<typeof schema>;

/** Opens (creating if needed) the database and applies pending migrations. Use ':memory:' in tests. */
export function openDb(file: string): Db {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const sqlite = new Database(file);
  sqlite.pragma('journal_mode = WAL');
  // Safe with WAL (a crash can lose the last commits, never corrupt the file) and skips an fsync per
  // commit, which matters because every streamed engine message is its own transaction.
  sqlite.pragma('synchronous = NORMAL');
  const db = drizzle(sqlite, { schema });
  // Migrations that rebuild a table drop the old one, which foreign keys would refuse. The pragma has no effect
  // inside the migrator's transaction, so it is turned off around it and the keys are checked afterwards
  // (SQLite's own procedure for changing a table: https://sqlite.org/lang_altertable.html#otheralter).
  sqlite.pragma('foreign_keys = OFF');
  migrate(db, { migrationsFolder: join(import.meta.dirname, 'migrations') });
  const broken = sqlite.pragma('foreign_key_check') as unknown[];
  if (broken.length) throw new Error(`Migration left ${broken.length} broken foreign keys`);
  sqlite.pragma('foreign_keys = ON');
  return db;
}
