import { randomUUID } from 'node:crypto';
import { CreatePromptTemplateRequest, UpdatePromptTemplateRequest } from '@iw/shared';
import { Hono } from 'hono';
import type { Db } from '../db/open.ts';
import { createTemplate, listTemplates, removeTemplate, updateTemplate } from '../store/templates.ts';

/** `/templates`: the composer's prompt templates. They only hold text; sending stays with you. */
export function templateRoutes(deps: { db: Db }): Hono {
  const api = new Hono();

  api.get('/templates', (c) => c.json(listTemplates(deps.db)));

  api.post('/templates', async (c) => {
    const parsed = CreatePromptTemplateRequest.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ error: 'A template needs a label (40 characters at most) and text' }, 400);
    const template = createTemplate(deps.db, { id: randomUUID(), ...parsed.data });
    return c.json(template, 201);
  });

  api.patch('/templates/:id', async (c) => {
    const parsed = UpdatePromptTemplateRequest.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ error: 'A template needs a label (40 characters at most) and text' }, 400);
    const template = updateTemplate(deps.db, c.req.param('id'), parsed.data);
    if (!template) return c.json({ error: 'Not found' }, 404);
    return c.json(template);
  });

  api.delete('/templates/:id', (c) => {
    if (!removeTemplate(deps.db, c.req.param('id'))) return c.json({ error: 'Not found' }, 404);
    return c.json({ removed: true });
  });

  return api;
}
