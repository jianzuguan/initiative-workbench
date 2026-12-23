import { describe, expect, it } from 'vitest';
import { openDb } from '../src/db/open.ts';
import { inboxItems } from '../src/db/schema.ts';
import { type InboxChange, inboxChanges } from '../src/inbox/rules.ts';
import {
  applyInboxChanges,
  expireAllRequests,
  getInboxItem,
  listInbox,
  resolveInboxItem,
  snoozeInboxItem,
} from '../src/store/inbox.ts';
import { updateNode } from '../src/store/nodes.ts';
import { createSession } from '../src/store/sessions.ts';

function setup() {
  const db = openDb(':memory:');
  createSession(db, { id: 's', engine: 'fake', title: 's', cwd: '/' });
  createSession(db, { id: 'o', engine: 'fake', title: 'o', cwd: '/' });
  const apply = (sessionId: string, changes: InboxChange[], now = 't1') =>
    applyInboxChanges(db, sessionId, changes, now);
  const question = (requestId: string, seq = 1) =>
    inboxChanges({
      sessionId: 's',
      seq,
      createdAt: 't',
      body: { type: 'question', requestId, questions: [{ question: 'Q?', options: [] }] },
    });
  const review = (sessionId: string, seq = 2): InboxChange[] => [
    {
      op: 'open',
      dedupeKey: `review:${sessionId}`,
      type: 'review',
      summary: 'done',
      payload: { type: 'review' },
      eventSeq: seq,
    },
  ];
  return { db, apply, question, review };
}

const resolutions = (db: ReturnType<typeof openDb>) =>
  db
    .select({ key: inboxItems.dedupeKey, resolution: inboxItems.resolution, resolvedAt: inboxItems.resolvedAt })
    .from(inboxItems)
    .all();

describe('inbox store', () => {
  it('records why and when each item closed', () => {
    const { db, apply, question, review } = setup();
    apply('s', [...question('r1'), ...question('r2'), ...review('s')]);
    apply('s', [{ op: 'close', dedupeKey: 'question:s:r1', resolution: 'cancelled' }], 't2');
    apply('s', [{ op: 'expireRequests' }], 't3');
    resolveInboxItem(db, listInbox(db, 't')[0]?.id ?? '', 'answered', 't4');
    expect(resolutions(db)).toEqual([
      { key: 'question:s:r1', resolution: 'cancelled', resolvedAt: 't2' },
      { key: 'question:s:r2', resolution: 'expired', resolvedAt: 't3' },
      { key: 'review:s', resolution: 'answered', resolvedAt: 't4' },
    ]);
    apply('s', question('r3'));
    expireAllRequests(db, 't5');
    expect(resolutions(db).at(-1)).toEqual({ key: 'question:s:r3', resolution: 'expired', resolvedAt: 't5' });
  });

  it('opens items and lists the live ones, oldest first', () => {
    const { db, apply, question, review } = setup();
    expect(apply('s', question('r1'), 't1')).toBe(true);
    expect(apply('o', review('o'), 't2')).toBe(true);
    expect(apply('s', [])).toBe(false);
    expect(listInbox(db, 't3').map((i) => [i.sessionId, i.type, i.state, i.createdAt])).toEqual([
      ['s', 'question', 'open', 't1'],
      ['o', 'review', 'open', 't2'],
    ]);
    const [first] = listInbox(db, 't3');
    expect(first).toMatchObject({ summary: 'Q?', payload: { type: 'question', requestId: 'r1' }, snoozedUntil: null });
  });

  it('reopens an item raised again under the same key, as new', () => {
    const { db, apply, review } = setup();
    apply('s', review('s', 2), 't1');
    const id = listInbox(db, 't1')[0]?.id ?? '';
    resolveInboxItem(db, id, 'done', 't2');
    expect(listInbox(db, 't2')).toEqual([]);
    apply('s', review('s', 5), 't3');
    expect(listInbox(db, 't3')).toEqual([expect.objectContaining({ id, state: 'open', createdAt: 't3' })]);
  });

  it('closes by key, reporting whether anything was open', () => {
    const { db, apply, question } = setup();
    apply('s', question('r1'));
    expect(apply('s', [{ op: 'close', dedupeKey: 'question:s:r1', resolution: 'cancelled' }])).toBe(true);
    expect(apply('s', [{ op: 'close', dedupeKey: 'question:s:r1', resolution: 'cancelled' }])).toBe(false);
    expect(listInbox(db, 't')).toEqual([]);
  });

  it('keeps the same request id from two sessions apart', () => {
    const { db, apply } = setup();
    const ask = (sessionId: string) =>
      inboxChanges({
        sessionId,
        seq: 1,
        createdAt: 't',
        body: { type: 'permission', requestId: 'ask-1', toolName: 'Echo', input: {} },
      });
    apply('s', ask('s'));
    apply('o', ask('o'));
    expect(listInbox(db, 't').map((i) => i.sessionId)).toEqual(['s', 'o']);
    const cancel = inboxChanges({
      sessionId: 's',
      seq: 2,
      createdAt: 't',
      body: { type: 'meta', kind: 'request_cancelled', data: { requestId: 'ask-1' } },
    });
    apply('s', cancel);
    expect(listInbox(db, 't').map((i) => i.sessionId)).toEqual(['o']);
  });

  it('expires only the stopped session’s requests', () => {
    const { db, apply, question, review } = setup();
    apply('s', [...question('r1'), ...review('s')]);
    apply(
      'o',
      inboxChanges({
        sessionId: 'o',
        seq: 1,
        createdAt: 't',
        body: { type: 'permission', requestId: 'p', toolName: 'Bash', input: {} },
      }),
    );
    expect(apply('s', [{ op: 'expireRequests' }])).toBe(true);
    expect(listInbox(db, 't').map((i) => `${i.sessionId}:${i.type}`)).toEqual(['s:review', 'o:permission']);
    expireAllRequests(db, 't');
    expect(listInbox(db, 't').map((i) => `${i.sessionId}:${i.type}`)).toEqual(['s:review']);
  });

  it('snoozes an item until its time, then lists it as open again', () => {
    const { db, apply, review } = setup();
    apply('s', review('s'));
    const id = listInbox(db, 't')[0]?.id ?? '';
    expect(snoozeInboxItem(db, id, '2026-12-16T12:00:00.000Z')).toBe(true);
    expect(listInbox(db, '2026-12-16T11:59:59.000Z')[0]).toMatchObject({
      state: 'snoozed',
      snoozedUntil: '2026-12-16T12:00:00.000Z',
    });
    expect(listInbox(db, '2026-12-16T12:00:00.000Z')[0]).toMatchObject({ state: 'open', snoozedUntil: null });
    resolveInboxItem(db, id, 'done', 't');
    expect(snoozeInboxItem(db, id, 'later')).toBe(false);
    expect(resolveInboxItem(db, id, 'done', 't')).toBe(false);
    expect(getInboxItem(db, id)?.state).toBe('done');
    expect(getInboxItem(db, 'nope')).toBeUndefined();
  });

  it('leaves out items of archived sessions', () => {
    const { db, apply, review } = setup();
    apply('s', review('s'));
    apply('o', review('o'));
    updateNode(db, 'o', { archivedAt: 'then' });
    expect(listInbox(db, 't').map((i) => i.sessionId)).toEqual(['s']);
  });
});
