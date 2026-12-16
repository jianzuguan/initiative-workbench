import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { CreateSessionRequest, type Health, SendMessageRequest, type Session } from '@iw/shared';
import { Hono } from 'hono';
import type { Db } from '../db/open.ts';
import { listEvents } from '../store/events.ts';
import { resolvePlacement } from '../store/placement.ts';
import { createSession, getSession, listSessions, nextOrder, siblingSessions } from '../store/sessions.ts';
import type { SupervisorRegistry } from '../supervisor/session-supervisor.ts';

export type RouteDeps = {
  db: Db;
  registry: SupervisorRegistry;
  health: Health;
  /** Working directory for sessions outside any initiative. */
  defaultCwd: string;
  onSessionCreated(session: Session): void;
};

export function apiRoutes(deps: RouteDeps): Hono {
  const api = new Hono();

  api.get('/health', (c) => c.json(deps.health));

  api.get('/sessions', (c) => c.json(listSessions(deps.db)));

  api.post('/sessions', async (c) => {
    const parsed = CreateSessionRequest.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ error: parsed.error.message }, 400);
    const { title, ...ids } = parsed.data;
    const resolved = resolvePlacement(deps.db, ids);
    if (!resolved.ok) return c.json({ error: resolved.error }, 400);
    const cwd = resolved.initiative?.cwd ?? deps.defaultCwd;
    mkdirSync(cwd, { recursive: true });
    const session = createSession(deps.db, {
      id: randomUUID(),
      engine: deps.health.engine,
      title,
      cwd,
      ...resolved.placement,
      order: nextOrder(siblingSessions(deps.db, resolved.placement)),
    });
    deps.onSessionCreated(session);
    return c.json(session, 201);
  });

  api.get('/sessions/:id', (c) => {
    const session = getSession(deps.db, c.req.param('id'));
    return session ? c.json(session) : c.json({ error: 'Not found' }, 404);
  });

  api.get('/sessions/:id/events', (c) => {
    const afterSeq = Number(c.req.query('afterSeq') ?? 0);
    return c.json(listEvents(deps.db, c.req.param('id'), Number.isFinite(afterSeq) ? afterSeq : 0));
  });

  api.post('/sessions/:id/messages', async (c) => {
    const supervisor = deps.registry.get(c.req.param('id'));
    if (!supervisor) return c.json({ error: 'Not found' }, 404);
    const parsed = SendMessageRequest.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ error: parsed.error.message }, 400);
    // The turn streams over the WebSocket; the request only confirms it was accepted.
    supervisor.send(parsed.data.text).catch((error: unknown) => console.error('send failed', error));
    return c.json({ accepted: true }, 202);
  });

  // Ends the current turn; the session stays ready for the next message.
  api.post('/sessions/:id/interrupt', async (c) => {
    const supervisor = deps.registry.get(c.req.param('id'));
    if (!supervisor) return c.json({ error: 'Not found' }, 404);
    await supervisor.interrupt();
    return c.json({ interrupted: true });
  });

  api.post('/sessions/:id/stop', async (c) => {
    const supervisor = deps.registry.get(c.req.param('id'));
    if (!supervisor) return c.json({ error: 'Not found' }, 404);
    await supervisor.stop();
    return c.json({ stopped: true });
  });

  return api;
}
