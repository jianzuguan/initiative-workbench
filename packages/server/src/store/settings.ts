import { Theme, type ThemeBase, ThemeMode } from '@iw/shared';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../db/open.ts';
import { settings } from '../db/schema.ts';

/** A saved setting, or undefined when it isn't set or isn't what we expect. */
function read<T>(db: Db, key: string, schema: z.ZodType<T>): T | undefined {
  const row = db.select().from(settings).where(eq(settings.key, key)).get();
  return row && schema.safeParse(JSON.parse(row.valueJson)).data;
}

/** Saves a setting; null forgets it, so its default is used again. */
function write(db: Db, key: string, value: unknown): void {
  if (value === null) {
    db.delete(settings).where(eq(settings.key, key)).run();
    return;
  }
  const valueJson = JSON.stringify(value);
  db.insert(settings).values({ key, valueJson }).onConflictDoUpdate({ target: settings.key, set: { valueJson } }).run();
}

/** The folder new terminals start in, or null for the default (home). */
export const getTerminalStartFolder = (db: Db): string | null => read(db, 'terminalStartFolder', z.string()) ?? null;
export const setTerminalStartFolder = (db: Db, folder: string | null): void => write(db, 'terminalStartFolder', folder);

/** Dark until chosen otherwise: the look the workbench always had. */
export const getThemeMode = (db: Db): ThemeMode => read(db, 'themeMode', ThemeMode) ?? 'dark';
export const setThemeMode = (db: Db, mode: ThemeMode): void => write(db, 'themeMode', mode);

/** The id of the theme used in light or dark mode, or null for the built-in one. */
export const getThemeSlot = (db: Db, base: ThemeBase): string | null => read(db, `${base}Theme`, z.string()) ?? null;
export const setThemeSlot = (db: Db, base: ThemeBase, id: string | null): void => write(db, `${base}Theme`, id);

export const listThemes = (db: Db): Theme[] => read(db, 'customThemes', z.array(Theme)) ?? [];

/** Adds a theme and starts using it for its base. */
export function createTheme(db: Db, theme: Theme): void {
  write(db, 'customThemes', [...listThemes(db), theme]);
  setThemeSlot(db, theme.base, theme.id);
}

/** False when there is no such theme. */
export function updateTheme(db: Db, id: string, change: Pick<Theme, 'title' | 'tokens'>): boolean {
  const themes = listThemes(db);
  if (!themes.some((t) => t.id === id)) return false;
  write(
    db,
    'customThemes',
    themes.map((t) => (t.id === id ? { ...t, ...change } : t)),
  );
  return true;
}

/** Removes a theme; if it was in use, its mode goes back to the built-in one. False when there is no such theme. */
export function removeTheme(db: Db, id: string): boolean {
  const themes = listThemes(db);
  const theme = themes.find((t) => t.id === id);
  if (!theme) return false;
  write(
    db,
    'customThemes',
    themes.filter((t) => t !== theme),
  );
  if (getThemeSlot(db, theme.base) === id) setThemeSlot(db, theme.base, null);
  return true;
}
