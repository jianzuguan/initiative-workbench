import { AnswerRequest, SnoozeRequest } from '@iw/shared';
import { Hono } from 'hono';
import type { Db } from '../db/open.ts';
import { getInboxItem, listInbox, resolveInboxItem, snoozeInboxItem } from '../store/inbox.ts';
import type { SupervisorRegistry } from '../supervisor/session-supervisor.ts';

export type InboxDeps = {
  db: Db;
  registry: Pick<SupervisorRegistry, 'get'>;
  onInboxChanged(): void;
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
