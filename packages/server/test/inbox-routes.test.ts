import type { EngineEventBody, InboxItem, Session } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { openDb } from '../src/db/open.ts';
import { inboxItems, initiatives, sessions } from '../src/db/schema.ts';
import type { AnswerPayload } from '../src/engines/types.ts';
import { inboxRoutes } from '../src/http/inbox.ts';
import { inboxChanges } from '../src/inbox/rules.ts';
import { appendEvents } from '../src/store/events.ts';
import { applyInboxChanges, listInbox } from '../src/store/inbox.ts';
import { createSession } from '../src/store/sessions.ts';
import type { SessionSupervisor } from '../src/supervisor/session-supervisor.ts';

function setup(answer: (requestId: string, response: AnswerPayload) => Promise<void> = async () => {}) {
  const db = openDb(':memory:');
  createSession(db, { id: 's', engine: 'fake', title: 's', cwd: '/' });
  const answers: unknown[] = [];
  const sent: [string, string][] = [];
  const created: Session[] = [];
  let changes = 0;
  const app = inboxRoutes({
    db,
    registry: {
      get: (id) =>
        id === 's'
          ? ({
              answer: async (requestId: string, response: AnswerPayload) => {
                answers.push([requestId, response]);
                await answer(requestId, response);
              },
            } as unknown as SessionSupervisor)
          : ({
              send: async (text: string) => {
                sent.push([id, text]);
              },
            } as unknown as SessionSupervisor),
    },
    onInboxChanged: () => {
      changes += 1;
    },
    engine: 'fake',
    onSessionCreated: (session) => created.push(session),
    now: () => new Date('2026-12-16T10:00:00.000Z'),
  });
  const raise = (sessionId: string, body: Parameters<typeof inboxChanges>[0]['body']) => {
    applyInboxChanges(
      db,
      sessionId,
      inboxChanges({ sessionId, seq: 1, createdAt: 't', body }),
      '2026-12-16T09:00:00.000Z',
    );
    return listInbox(db, '2026-12-16T10:00:00.000Z').at(-1) as InboxItem;
  };
  const post = async (path: string, body: unknown) => {
    const response = await app.request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
    return [response.status, await response.json()];
  };
  const list = async () => (await (await app.request('/inbox')).json()) as InboxItem[];
  return { db, app, answers, sent, created, raise, post, list, changes: () => changes };
}

const permission = { type: 'permission', requestId: 'p1', toolName: 'Bash', input: { command: 'ls' } } as const;
const question: EngineEventBody = {
  type: 'question',
  requestId: 'q1',
  questions: [{ question: 'Which?', options: ['A', 'B'] }],
};

describe('inbox routes', () => {
  it('lists what is waiting', async () => {
    const s = setup();
    s.raise('s', permission);
    expect((await s.list()).map((i) => i.summary)).toEqual(['Bash: ls']);
  });

  it('answers a permission request and closes the item', async () => {
    const s = setup();
    const item = s.raise('s', permission);
    expect(await s.post(`/inbox/${item.id}/answer`, { kind: 'permission', decision: 'allow', remember: true })).toEqual(
      [200, { answered: true }],
    );
    expect(s.answers).toEqual([['p1', { kind: 'permission', decision: 'allow', remember: true }]]);
    expect(await s.list()).toEqual([]);
    expect(s.changes()).toBe(1);
    expect(await s.post(`/inbox/${item.id}/answer`, { kind: 'permission', decision: 'allow' })).toEqual([
      404,
      { error: 'Not found or already closed' },
    ]);
  });

  it('answers a question', async () => {
    const s = setup();
    const item = s.raise('s', question);
    expect(await s.post(`/inbox/${item.id}/answer`, { kind: 'question', answers: { 'Which?': 'B' } })).toEqual([
      200,
      { answered: true },
    ]);
    expect(s.answers).toEqual([['q1', { kind: 'question', answers: { 'Which?': 'B' } }]]);
  });

  it('refuses an answer of the wrong kind or shape', async () => {
    const s = setup();
    const item = s.raise('s', question);
    expect(await s.post(`/inbox/${item.id}/answer`, { kind: 'permission', decision: 'allow' })).toEqual([
      400,
      { error: 'This item needs a question answer' },
    ]);
    const [status] = await s.post(`/inbox/${item.id}/answer`, 'nope');
    expect(status).toBe(400);
    const review = s.raise('s', { type: 'final', result: 'success' });
    expect((await s.post(`/inbox/${review.id}/answer`, { kind: 'question', answers: {} }))[1]).toEqual({
      error: 'This item needs a review answer',
    });
    expect(s.answers).toEqual([]);
  });

  it('closes a request whose session has stopped, and says so', async () => {
    const s = setup(async () => {
      throw new Error('The session is not running');
    });
    const item = s.raise('s', permission);
    expect(await s.post(`/inbox/${item.id}/answer`, { kind: 'permission', decision: 'deny' })).toEqual([
      409,
      { error: 'That request is no longer waiting: its session stopped' },
    ]);
    expect(await s.list()).toEqual([]);
    expect(s.changes()).toBe(1);
  });

  it('closes a request whose session no longer exists', async () => {
    const s = setup();
    createSession(s.db, { id: 'gone', engine: 'fake', title: 'g', cwd: '/' });
    const item = s.raise('gone', permission);
    expect((await s.post(`/inbox/${item.id}/answer`, { kind: 'permission', decision: 'allow' }))[0]).toBe(409);
    expect(s.db.select({ r: inboxItems.resolution }).from(inboxItems).get()).toEqual({ r: 'expired' });
  });

  it('records an answered request as answered, and explains a malformed answer', async () => {
    const s = setup();
    const item = s.raise('s', permission);
    const [status, body] = await s.post(`/inbox/${item.id}/answer`, { kind: 'permission', decision: 'maybe' });
    expect(status).toBe(400);
    expect((body as { error: string }).error).toContain('decision');
    await s.post(`/inbox/${item.id}/answer`, { kind: 'permission', decision: 'allow' });
    expect(s.db.select({ r: inboxItems.resolution }).from(inboxItems).get()).toEqual({ r: 'answered' });
  });

  it('uses the real clock by default', async () => {
    const db = openDb(':memory:');
    const app = inboxRoutes({
      db,
      registry: { get: () => undefined },
      onInboxChanged: () => {},
      engine: 'fake',
      onSessionCreated: () => {},
    });
    createSession(db, { id: 's', engine: 'fake', title: 's', cwd: '/' });
    applyInboxChanges(
      db,
      's',
      inboxChanges({ sessionId: 's', seq: 1, createdAt: 't', body: { type: 'final', result: 'success' } }),
      't',
    );
    const [item] = (await (await app.request('/inbox')).json()) as InboxItem[];
    const response = await app.request(`/inbox/${item?.id}/snooze`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"minutes":1}',
    });
    const { snoozedUntil } = (await response.json()) as { snoozedUntil: string };
    expect(Math.abs(Date.parse(snoozedUntil) - (Date.now() + 60_000))).toBeLessThan(5_000);
  });

  it('snoozes an item for some minutes', async () => {
    const s = setup();
    const item = s.raise('s', permission);
    expect(await s.post(`/inbox/${item.id}/snooze`, { minutes: 30 })).toEqual([
      200,
      { snoozedUntil: '2026-12-16T10:30:00.000Z' },
    ]);
    expect((await s.list())[0]).toMatchObject({ state: 'snoozed', snoozedUntil: '2026-12-16T10:30:00.000Z' });
    expect(s.changes()).toBe(1);
    expect((await s.post(`/inbox/${item.id}/snooze`, { minutes: 0 }))[0]).toBe(400);
    expect(await s.post('/inbox/nope/snooze', { minutes: 5 })).toEqual([404, { error: 'Not found or already closed' }]);
  });

  it('marks reviews and errors done, but not requests', async () => {
    const s = setup();
    const review = s.raise('s', { type: 'final', result: 'success' });
    expect(await s.post(`/inbox/${review.id}/done`, {})).toEqual([200, { done: true }]);
    expect(s.changes()).toBe(1);
    const request = s.raise('s', question);
    expect(await s.post(`/inbox/${request.id}/done`, {})).toEqual([
      400,
      { error: 'Answer this request instead (or stop the session)' },
    ]);
    const asked = s.raise('s', permission);
    expect((await s.post(`/inbox/${asked.id}/done`, {}))[0]).toBe(400);
    expect(await s.post('/inbox/nope/done', {})).toEqual([404, { error: 'Not found or already closed' }]);
  });
});

describe('research this', () => {
  it('starts a side session next to the item’s session, asks it, and shows it on the card', async () => {
    const s = setup();
    s.db.update(sessions).set({ title: 'Fix login', cwd: '/w/app', initiativeId: null }).run();
    appendEvents(s.db, 's', {
      bodies: [
        { type: 'user_message', text: 'go' },
        { type: 'text', messageId: 'm', text: 'Done before', fromSubagent: false },
        { type: 'final', result: 'success' },
      ],
    });
    const item = s.raise('s', permission);
    const before = s.changes();
    const [status, body] = await s.post(`/inbox/${item.id}/research`, {});
    expect(status).toBe(201);
    const [session] = s.created;
    expect(session).toMatchObject({ title: 'Research: Bash: ls', cwd: '/w/app', engine: 'fake', kind: 'research' });
    expect(body).toMatchObject({
      id: item.id,
      research: { sessionId: session?.id, title: 'Research: Bash: ls', state: 'working', answer: null },
    });
    expect(s.sent).toHaveLength(1);
    expect(s.sent[0]?.[0]).toBe(session?.id);
    expect(s.sent[0]?.[1]).toContain('"Fix login"');
    expect(s.sent[0]?.[1]).toContain('Done before');
    expect(s.changes()).toBe(before + 1);
    // Its answer shows once a turn finishes.
    appendEvents(s.db, session?.id ?? '', {
      bodies: [
        { type: 'user_message', text: 'q' },
        { type: 'text', messageId: 'r', text: 'It only lists files: safe.', fromSubagent: false },
        { type: 'final', result: 'success' },
      ],
    });
    expect((await s.list())[0]?.research).toMatchObject({ state: 'answered', answer: 'It only lists files: safe.' });
  });

  it('places the research session where the item’s session is', async () => {
    const s = setup();
    s.db.insert(initiatives).values({ id: 'i', slug: 'i', name: 'i', cwd: '/i' }).run();
    s.db.update(sessions).set({ initiativeId: 'i' }).run();
    createSession(s.db, { id: 'other', engine: 'fake', title: 'o', cwd: '/i', initiativeId: 'i', order: 4 });
    const item = s.raise('s', permission);
    await s.post(`/inbox/${item.id}/research`, {});
    expect(s.created[0]).toMatchObject({
      initiativeId: 'i',
      directionId: null,
      groupId: null,
      featureId: null,
      order: 5,
    });
  });

  it('refuses a second research, a closed item, and an unknown one', async () => {
    const s = setup();
    const item = s.raise('s', permission);
    await s.post(`/inbox/${item.id}/research`, {});
    expect(await s.post(`/inbox/${item.id}/research`, {})).toEqual([
      409,
      { error: 'This is already being researched' },
    ]);
    expect(await s.post('/inbox/nope/research', {})).toEqual([404, { error: 'Not found or already closed' }]);
    await s.post(`/inbox/${item.id}/answer`, { kind: 'permission', decision: 'allow' });
    expect(await s.post(`/inbox/${item.id}/research`, {})).toEqual([404, { error: 'Not found or already closed' }]);
    expect(s.created).toHaveLength(1);
  });

  it('lets research that stopped without an answer be tried again', async () => {
    const s = setup();
    const item = s.raise('s', permission);
    await s.post(`/inbox/${item.id}/research`, {});
    const first = s.created[0]?.id ?? '';
    appendEvents(s.db, first, {
      bodies: [
        { type: 'user_message', text: 'q' },
        { type: 'final', result: 'interrupted' },
      ],
    });
    expect((await s.list())[0]?.research).toMatchObject({ sessionId: first, state: 'stopped', answer: null });
    expect((await s.post(`/inbox/${item.id}/research`, {}))[0]).toBe(201);
    expect((await s.list())[0]?.research?.sessionId).toBe(s.created[1]?.id);
  });

  it('drops the research when the item reopens for new work', async () => {
    const s = setup();
    const review = s.raise('s', { type: 'final', result: 'success' });
    await s.post(`/inbox/${review.id}/research`, {});
    expect((await s.list())[0]?.research).not.toBeNull();
    s.raise('s', { type: 'final', result: 'success' });
    expect((await s.list())[0]?.research).toBeNull();
  });
});
