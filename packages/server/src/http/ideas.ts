import { randomUUID } from 'node:crypto';
import { CreateIdeaRequest, UpdateIdeaRequest } from '@iw/shared';
import { Hono } from 'hono';
import type { Db } from '../db/open.ts';
import { createIdea, listIdeas, updateIdea } from '../store/ideas.ts';

export type IdeasDeps = { db: Db; onIdeasChanged(): void; now?: () => Date };

/** `/ideas`: capture an idea, list them, and review them (pick up, discard, restore). */
export function ideasRoutes(deps: IdeasDeps): Hono {
  const api = new Hono();
  const now = () => (deps.now?.() ?? new Date()).toISOString();

  api.get('/ideas', (c) => c.json(listIdeas(deps.db)));

  api.post('/ideas', async (c) => {
    const parsed = CreateIdeaRequest.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ error: parsed.error.message }, 400);
    const { text, rawTranscript = null, source } = parsed.data;
    const idea = createIdea(deps.db, { id: randomUUID(), text, rawTranscript, source });
    deps.onIdeasChanged();
    return c.json(idea, 201);
  });

  api.patch('/ideas/:id', async (c) => {
    const parsed = UpdateIdeaRequest.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ error: parsed.error.message }, 400);
    const idea = updateIdea(deps.db, c.req.param('id'), parsed.data, now());
    if (!idea) return c.json({ error: 'Not found' }, 404);
    deps.onIdeasChanged();
    return c.json(idea);
  });

  return api;
}
