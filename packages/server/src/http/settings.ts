import { statSync } from 'node:fs';
import { type Settings, UpdateSettingsRequest } from '@iw/shared';
import { Hono } from 'hono';
import type { Db } from '../db/open.ts';
import { parseStartFolder } from '../settings/start-folder.ts';
import { getTerminalStartFolder, setTerminalStartFolder } from '../store/settings.ts';

const isFolder = (path: string) => statSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false;

/** `/settings`: app-wide settings (for now, where new terminals start). */
export function settingsRoutes(deps: { db: Db; home: string }): Hono {
  const api = new Hono();
  const current = (): Settings => ({ terminalStartFolder: getTerminalStartFolder(deps.db), home: deps.home });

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
    return c.json(current());
  });

  return api;
}
