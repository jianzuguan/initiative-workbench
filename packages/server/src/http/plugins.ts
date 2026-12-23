import { type Plugin, type PluginList, type PluginPage, UpdatePluginRequest } from '@iw/shared';
import { Hono } from 'hono';
import type { Db } from '../db/open.ts';
import { type FoundPlugin, findPlugins, readPluginPage } from '../plugins/folder.ts';
import { getEnabledPlugins, setPluginEnabled } from '../store/plugins.ts';

/** `/plugins`: the panels found in the plugins folder, switching them on and off, and their pages. */
export function pluginRoutes(deps: { db: Db; folder: string }): Hono {
  const api = new Hono();
  // One that can't run is never on, whatever was saved while it could.
  const withState = (found: FoundPlugin, enabled: string[]): Plugin => ({
    ...found,
    enabled: found.problem === null && enabled.includes(found.id),
  });

  api.get('/plugins', (c) => {
    const enabled = getEnabledPlugins(deps.db);
    const list: PluginList = {
      folder: deps.folder,
      plugins: findPlugins(deps.folder).map((found) => withState(found, enabled)),
    };
    return c.json(list);
  });

  api.patch('/plugins/:id', async (c) => {
    const parsed = UpdatePluginRequest.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ error: 'Say whether the plugin is enabled' }, 400);
    const found = findPlugins(deps.folder).find((plugin) => plugin.id === c.req.param('id'));
    if (!found) return c.json({ error: 'Unknown plugin' }, 404);
    if (parsed.data.enabled && found.problem !== null) return c.json({ error: found.problem }, 409);
    setPluginEnabled(deps.db, found.id, parsed.data.enabled);
    return c.json(withState(found, getEnabledPlugins(deps.db)));
  });

  api.get('/plugins/:id/page', (c) => {
    const id = c.req.param('id');
    const html = getEnabledPlugins(deps.db).includes(id) ? readPluginPage(deps.folder, id) : undefined;
    if (html === undefined) return c.json({ error: 'No such plugin, or it is off' }, 404);
    return c.json({ html } satisfies PluginPage);
  });

  return api;
}
