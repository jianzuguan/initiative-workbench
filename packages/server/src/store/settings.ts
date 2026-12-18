import { eq } from 'drizzle-orm';
import type { Db } from '../db/open.ts';
import { settings } from '../db/schema.ts';

const TERMINAL_START_FOLDER = 'terminalStartFolder';

/** The folder new terminals start in, or null for the default (home). */
export function getTerminalStartFolder(db: Db): string | null {
  const row = db.select().from(settings).where(eq(settings.key, TERMINAL_START_FOLDER)).get();
  if (!row) return null;
  const value: unknown = JSON.parse(row.valueJson);
  return typeof value === 'string' ? value : null;
}

/** Saves the folder new terminals start in; null forgets it, so home is used again. */
export function setTerminalStartFolder(db: Db, folder: string | null): void {
  if (folder === null) {
    db.delete(settings).where(eq(settings.key, TERMINAL_START_FOLDER)).run();
    return;
  }
  const valueJson = JSON.stringify(folder);
  db.insert(settings)
    .values({ key: TERMINAL_START_FOLDER, valueJson })
    .onConflictDoUpdate({ target: settings.key, set: { valueJson } })
    .run();
}
