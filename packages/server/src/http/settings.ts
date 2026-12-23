import { randomUUID } from 'node:crypto';
import { statSync } from 'node:fs';
import { CreateThemeRequest, type Settings, UpdateSettingsRequest, UpdateThemeRequest } from '@iw/shared';
import { Hono } from 'hono';
import type { Db } from '../db/open.ts';
import { parseStartFolder } from '../settings/start-folder.ts';
import {
  createTheme,
  getTerminalStartFolder,
  getThemeMode,
  getThemeSlot,
  listThemes,
  removeTheme,
  setTerminalStartFolder,
  setThemeMode,
  setThemeSlot,
  updateTheme,
} from '../store/settings.ts';

const isFolder = (path: string) => statSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false;

const firstProblem = (error: { issues: { message: string }[] }) => error.issues[0]?.message ?? 'Not a valid theme';

/** `/settings`: app-wide settings (where new terminals start, the theme), and `/themes`: the custom themes. */
export function settingsRoutes(deps: { db: Db; home: string }): Hono {
  const api = new Hono();
  const current = (): Settings => ({
    terminalStartFolder: getTerminalStartFolder(deps.db),
    home: deps.home,
    themeMode: getThemeMode(deps.db),
    lightTheme: getThemeSlot(deps.db, 'light'),
    darkTheme: getThemeSlot(deps.db, 'dark'),
    customThemes: listThemes(deps.db),
  });

  api.get('/settings', (c) => c.json(current()));

  api.patch('/settings', async (c) => {
    const parsed = UpdateSettingsRequest.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ error: 'Not a valid setting' }, 400);
    const folder = parsed.data.terminalStartFolder;
    if (folder === null) setTerminalStartFolder(deps.db, null);
    if (typeof folder === 'string') {
      const result = parseStartFolder(folder, deps.home);
      if ('problem' in result) return c.json({ error: result.problem }, 400);
      if (!isFolder(result.path)) return c.json({ error: `There is no folder at ${result.path}` }, 400);
      setTerminalStartFolder(deps.db, result.path);
    }
    const { themeMode, lightTheme, darkTheme } = parsed.data;
    if (themeMode) setThemeMode(deps.db, themeMode);
    if (lightTheme !== undefined) setThemeSlot(deps.db, 'light', lightTheme);
    if (darkTheme !== undefined) setThemeSlot(deps.db, 'dark', darkTheme);
    return c.json(current());
  });

  // Every change to a theme answers with all the settings, since it can change which theme is in use.
  api.post('/themes', async (c) => {
    const parsed = CreateThemeRequest.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ error: firstProblem(parsed.error) }, 400);
    createTheme(deps.db, { id: `custom:${randomUUID()}`, ...parsed.data });
    return c.json(current(), 201);
  });

  api.put('/themes/:id', async (c) => {
    const parsed = UpdateThemeRequest.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ error: firstProblem(parsed.error) }, 400);
    if (!updateTheme(deps.db, c.req.param('id'), parsed.data)) return c.json({ error: 'Not found' }, 404);
    return c.json(current());
  });

  api.delete('/themes/:id', (c) => {
    if (!removeTheme(deps.db, c.req.param('id'))) return c.json({ error: 'Not found' }, 404);
    return c.json(current());
  });

  return api;
}
