import { randomUUID } from 'node:crypto';
import { AnswerRequest, type Session, SnoozeRequest } from '@iw/shared';
import { Hono } from 'hono';
import type { Db } from '../db/open.ts';
import { latestAnswer, researchPrompt } from '../inbox/research.ts';
import { listEvents } from '../store/events.ts';
import { getInboxItem, listInbox, resolveInboxItem, setResearchSession, snoozeInboxItem } from '../store/inbox.ts';
import { createSession, getSession, nextOrder, siblingSessions } from '../store/sessions.ts';
import type { SupervisorRegistry } from '../supervisor/session-supervisor.ts';

export type InboxDeps = {
  db: Db;
  registry: Pick<SupervisorRegistry, 'get'>;
  onInboxChanged(): void;
  /** The engine new research sessions run on. */
  engine: string;
  onSessionCreated(session: Session): void;
  now?: () => Date;
};

const LIVE = new Set(['open', 'snoozed']);

/** `/inbox`: list what is waiting, answer requests, snooze, and mark items done. */
export function inboxRoutes(deps: InboxDeps): Hono {
  const api = new Hono();
  const now = () => (deps.now?.() ?? new Date()).toISOString();
  const live = (id: string) => {
    const item = getInboxItem(deps.db, id);
    return item && LIVE.has(item.state) ? item : undefined;
  };

  api.get('/inbox', (c) => c.json(listInbox(deps.db, now())));

  // Sends the answer to the session's waiting process, which then carries on.
  api.post('/inbox/:id/answer', async (c) => {
    const item = live(c.req.param('id'));
    if (!item) return c.json({ error: 'Not found or already closed' }, 404);
    const parsed = AnswerRequest.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ error: parsed.error.message }, 400);
    if (item.payload.type !== parsed.data.kind) {
      return c.json({ error: `This item needs a ${item.payload.type} answer` }, 400);
    }
    const { requestId } = item.payload;
    try {
      const supervisor = deps.registry.get(item.sessionId);
      if (!supervisor) throw new Error('Unknown session');
      await supervisor.answer(requestId, parsed.data);
    } catch {
      // The process that asked has gone (stopped, restarted), so nothing can take the answer.
      resolveInboxItem(deps.db, item.id, 'expired', now());
      deps.onInboxChanged();
      return c.json({ error: 'That request is no longer waiting: its session stopped' }, 409);
    }
    resolveInboxItem(deps.db, item.id, 'answered', now());
    deps.onInboxChanged();
    return c.json({ answered: true });
  });

  api.post('/inbox/:id/snooze', async (c) => {
    const item = live(c.req.param('id'));
    if (!item) return c.json({ error: 'Not found or already closed' }, 404);
    const parsed = SnoozeRequest.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ error: parsed.error.message }, 400);
    const until = new Date((deps.now?.() ?? new Date()).getTime() + parsed.data.minutes * 60_000).toISOString();
    snoozeInboxItem(deps.db, item.id, until);
    deps.onInboxChanged();
    return c.json({ snoozedUntil: until });
  });

  // Starts a side session that looks into the item, next to the session it came from. Its answer
  // shows on the card; nothing goes back to the waiting session unless you send it.
  api.post('/inbox/:id/research', async (c) => {
    const item = live(c.req.param('id'));
    if (!item) return c.json({ error: 'Not found or already closed' }, 404);
    // Research that stopped without an answer can be tried again.
    if (item.research && item.research.state !== 'stopped') {
      return c.json({ error: 'This is already being researched' }, 409);
    }
    const parent = getSession(deps.db, item.sessionId);
    if (!parent) return c.json({ error: 'Not found or already closed' }, 404);
    const lastAnswer = latestAnswer(listEvents(deps.db, parent.id).map((e) => e.body));
    const placement = {
      initiativeId: parent.initiativeId,
      directionId: parent.directionId,
      groupId: parent.groupId,
      featureId: parent.featureId,
    };
    const session = createSession(deps.db, {
      id: randomUUID(),
      engine: deps.engine,
      kind: 'research',
      title: `Research: ${item.summary}`.slice(0, 200),
      cwd: parent.cwd,
      ...placement,
      order: nextOrder(siblingSessions(deps.db, placement)),
    });
    setResearchSession(deps.db, item.id, session.id);
    deps.onSessionCreated(session);
    deps.registry
      .get(session.id)
      ?.send(researchPrompt(item, { title: parent.title, lastAnswer }))
      .catch((error: unknown) => console.error('research send failed', error));
    deps.onInboxChanged();
    return c.json(getInboxItem(deps.db, item.id), 201);
  });

  api.post('/inbox/:id/done', (c) => {
    const item = live(c.req.param('id'));
    if (!item) return c.json({ error: 'Not found or already closed' }, 404);
    // A request keeps its session blocked until answered, so it can't just be dismissed.
    if (item.type === 'question' || item.type === 'permission') {
      return c.json({ error: 'Answer this request instead (or stop the session)' }, 400);
    }
    resolveInboxItem(deps.db, item.id, 'done', now());
    deps.onInboxChanged();
    return c.json({ done: true });
  });

  return api;
}
