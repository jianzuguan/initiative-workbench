import type { Session } from '@iw/shared';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { openDb } from '../src/db/open.ts';
import { events } from '../src/db/schema.ts';
import { archiveSession, createBranch, keepBranch, restoreSession, turnOwner } from '../src/store/branch.ts';
import { answerEvents, appendEvents, listEvents } from '../src/store/events.ts';
import { moveNode } from '../src/store/move.ts';
import { createNode } from '../src/store/nodes.ts';
import { createSession, getSession, sessionSubtree, siblingSessions } from '../src/store/sessions.ts';

function setup() {
  const db = openDb(':memory:');
  createNode(db, { id: 'i', parentId: null, name: 'i', cwd: '/i', order: 0 });
  createNode(db, { id: 'f', parentId: 'i', name: 'f', cwd: null, order: 0 });
  const parent = createSession(db, {
    id: 'p',
    engine: 'claude-sdk',
    title: 'parent',
    cwd: '/work',
    parentId: 'f',
    engineSessionId: 'e-p',
  });
  appendEvents(db, 'p', { bodies: [{ type: 'user_message', text: 'hi' }] });
  appendEvents(db, 'p', { raw: { engine: 'claude-sdk', json: {} }, bodies: [{ type: 'final', result: 'success' }] });
  const branch = (id: string, from = parent, temporary = false) =>
    createBranch(db, getSession(db, from.id) ?? from, { id, engineSessionId: `e-${id}`, title: id, temporary });
  return { db, parent, branch };
}

describe('createBranch', () => {
  it('makes a child under the parent, in its folder, with the forked engine id', () => {
    const { branch } = setup();
    expect(branch('b')).toMatchObject({
      id: 'b',
      engine: 'claude-sdk',
      engineSessionId: 'e-b',
      cwd: '/work',
      kind: 'branch',
      parentId: 'p',
      status: 'idle',
      archivedAt: null,
      order: 0,
    });
  });

  it('reads the parent’s history up to the fork point instead of copying it', () => {
    const { db, branch } = setup();
    expect(branch('b').forkedFromSeq).toBe(2);
    expect(listEvents(db, 'b').map((e) => [e.sessionId, e.seq, e.body.type])).toEqual([
      ['b', 1, 'user_message'],
      ['b', 2, 'final'],
    ]);
    expect(db.select().from(events).where(eq(events.sessionId, 'b')).all()).toEqual([]);
    // New events carry on after the fork point and stay the branch's own; the parent is untouched.
    expect(appendEvents(db, 'b', { bodies: [{ type: 'user_message', text: 'more' }] })[0]?.seq).toBe(3);
    expect(listEvents(db, 'p')).toHaveLength(2);
    // What the parent says after the fork isn't part of the branch.
    appendEvents(db, 'p', { bodies: [{ type: 'user_message', text: 'later' }] });
    expect(listEvents(db, 'b').map((e) => e.body)).toEqual([
      { type: 'user_message', text: 'hi' },
      { type: 'final', result: 'success' },
      { type: 'user_message', text: 'more' },
    ]);
    expect(listEvents(db, 'b', 2).map((e) => e.seq)).toEqual([3]);
  });

  it('reads through a chain of forks, each source up to where the next forked', () => {
    const { db, branch } = setup();
    const b = branch('b');
    appendEvents(db, 'b', { bodies: [{ type: 'user_message', text: 'in b' }] });
    const c = branch('c', b);
    expect(c.forkedFromSeq).toBe(3);
    appendEvents(db, 'b', { bodies: [{ type: 'user_message', text: 'b after c' }] });
    appendEvents(db, 'c', { bodies: [{ type: 'user_message', text: 'in c' }] });
    expect(listEvents(db, 'c').map((e) => [e.seq, e.body.type === 'user_message' ? e.body.text : e.body.type])).toEqual(
      [
        [1, 'hi'],
        [2, 'final'],
        [3, 'in b'],
        [4, 'in c'],
      ],
    );
    expect(answerEvents(db, 'c').map((e) => e.seq)).toEqual([1, 2, 3, 4]);
    expect(answerEvents(db, 'c', 2).map((e) => e.seq)).toEqual([3, 4]);
  });

  it('forks at an earlier turn, reading the source only up to it, even through another fork', () => {
    const { db, branch } = setup();
    const b = branch('b');
    appendEvents(db, 'b', { bodies: [{ type: 'user_message', text: 'in b' }] });
    // A fork of b at seq 1, before b's own fork point: only p's first event belongs to it.
    const c = createBranch(db, b, { id: 'c', engineSessionId: 'e-c', title: 'c', temporary: false, atSeq: 1 });
    expect(c.forkedFromSeq).toBe(1);
    expect(listEvents(db, 'c').map((e) => e.body.type)).toEqual(['user_message']);
    expect(appendEvents(db, 'c', { bodies: [{ type: 'user_message', text: 'in c' }] })[0]?.seq).toBe(2);
    expect(listEvents(db, 'c').map((e) => (e.body.type === 'user_message' ? e.body.text : ''))).toEqual(['hi', 'in c']);
  });

  it('carries on from the fork point when a branch is forked before it has events of its own', () => {
    const { db, branch } = setup();
    const c = branch('c', branch('b'));
    expect(c.forkedFromSeq).toBe(2);
    expect(listEvents(db, 'c').map((e) => e.seq)).toEqual([1, 2]);
  });

  it('still reads a branch made before forks read through, which holds its own copy', () => {
    const { db } = setup();
    createSession(db, { id: 'old', engine: 'claude-sdk', title: 'old', cwd: '/work', parentId: 'p', kind: 'branch' });
    appendEvents(db, 'old', { bodies: [{ type: 'user_message', text: 'copied' }] });
    expect(listEvents(db, 'old').map((e) => e.body)).toEqual([{ type: 'user_message', text: 'copied' }]);
  });

  it('numbers branches after their siblings and marks temporary ones', () => {
    const { branch } = setup();
    expect(branch('b1').order).toBe(0);
    expect(branch('b2', undefined, true)).toMatchObject({ order: 1, kind: 'temp' });
  });

  it('keeps branches and archived sessions out of their place’s ordering', () => {
    const { db, branch } = setup();
    branch('b');
    createSession(db, { id: 'gone', engine: 'x', title: 'x', cwd: '/', parentId: 'f' });
    archiveSession(db, 'gone', 't');
    expect(siblingSessions(db, 'f').map((s) => s.id)).toEqual(['p']);
  });
});

describe('subtrees', () => {
  it('lists a session and every branch below it, parents first', () => {
    const { db, parent, branch } = setup();
    const b = branch('b');
    branch('c', b);
    branch('d');
    expect(sessionSubtree(db, parent.id).map((s) => s.id)).toEqual(['p', 'b', 'd', 'c']);
    expect(sessionSubtree(db, 'b').map((s) => s.id)).toEqual(['b', 'c']);
    expect(sessionSubtree(db, 'nope')).toEqual([]);
  });

  it('archives and restores a session with its branches only', () => {
    const { db, branch } = setup();
    const b = branch('b');
    branch('c', b);
    branch('d');
    expect(archiveSession(db, 'b', 'then').map((s) => [s.id, s.archivedAt])).toEqual([
      ['b', 'then'],
      ['c', 'then'],
    ]);
    expect(getSession(db, 'd')?.archivedAt).toBeNull();
    expect(getSession(db, 'p')?.archivedAt).toBeNull();
    expect(restoreSession(db, 'b').map((s) => [s.id, s.archivedAt, s.order])).toEqual([
      ['b', null, 0],
      ['c', null, 0],
    ]);
    expect(archiveSession(db, 'nope', 'x')).toEqual([]);
    expect(restoreSession(db, 'nope')).toEqual([]);
    expect(restoreSession(db, 'b')).toEqual([]);
  });

  it('restores only what one archive took, leaving branches archived on their own before', () => {
    const { db, branch } = setup();
    branch('aside', undefined, true);
    branch('kept');
    archiveSession(db, 'aside', 'first');
    expect(archiveSession(db, 'p', 'second').map((s) => s.id)).toEqual(['p', 'kept']);
    expect(getSession(db, 'aside')?.archivedAt).toBe('first');
    expect(restoreSession(db, 'p').map((s) => s.id)).toEqual(['p', 'kept']);
    expect(getSession(db, 'aside')?.archivedAt).toBe('first');
  });

  it('puts a restored session last in its place, since its slot may be taken', () => {
    const { db } = setup();
    const place = { parentId: 'f' };
    createSession(db, { id: 'q', engine: 'x', title: 'q', cwd: '/', order: 1, ...place });
    archiveSession(db, 'p', 't');
    createSession(db, { id: 'r', engine: 'x', title: 'r', cwd: '/', order: 2, ...place });
    expect(restoreSession(db, 'p')[0]?.order).toBe(3);
  });

  it('keeps a temporary branch', () => {
    const { db, branch } = setup();
    branch('t', undefined, true);
    expect(keepBranch(db, 't').kind).toBe('branch');
  });

  it('moves forks with their parent and refuses to move a fork on its own', () => {
    const { db, branch } = setup();
    const b = branch('b');
    branch('c', b);
    expect(moveNode(db, { kind: 'session', id: 'b', parentId: 'i', index: 0 })).toEqual({
      ok: false,
      status: 400,
      error: 'A fork stays under the session it came from',
    });
    expect(moveNode(db, { kind: 'session', id: 'p', parentId: 'i', index: 0 })).toEqual({ ok: true });
    for (const id of ['p', 'b', 'c']) {
      expect(getSession(db, id)?.workItemId).toBeNull();
    }
    expect(getSession(db, 'p')?.parentId).toBe('i');
    expect(getSession(db, 'c')?.parentId).toBe('b');
  });
});

describe('turnOwner', () => {
  it('finds the chat whose own conversation holds a turn, walking up through fork points', () => {
    const { db, parent, branch } = setup();
    const owner = (id: string, atSeq: number) => turnOwner(db, getSession(db, id) as Session, atSeq).id;
    expect(owner('p', 2)).toBe('p');
    const b = branch('b');
    appendEvents(db, 'b', { bodies: [{ type: 'final', result: 'success' }] });
    expect(owner('b', 2)).toBe('p');
    expect(owner('b', 3)).toBe('b');
    branch('c', b);
    expect(owner('c', 1)).toBe('p');
    expect(owner('c', 3)).toBe('b');
    expect(owner('c', 4)).toBe('c');
    expect(parent.kind).toBe('main');
  });

  it('tells a fork made before read-through by the rows it copied unchanged', () => {
    const { db } = setup();
    createSession(db, { id: 'old', engine: 'claude-sdk', title: 'old', cwd: '/w', parentId: 'p', kind: 'temp' });
    // What the old copy did: the parent's rows with their seqs and times.
    for (const row of db.select().from(events).where(eq(events.sessionId, 'p')).all()) {
      db.insert(events)
        .values({ sessionId: 'old', seq: row.seq, type: row.type, bodyJson: row.bodyJson, createdAt: row.createdAt })
        .run();
    }
    appendEvents(db, 'old', { bodies: [{ type: 'final', result: 'success' }] });
    const old = getSession(db, 'old') as Session;
    expect(turnOwner(db, old, 2).id).toBe('p');
    expect(turnOwner(db, old, 3).id).toBe('old');
    // A row that differs from the parent's (same seq, other body or time) is the fork's own.
    appendEvents(db, 'p', { bodies: [{ type: 'user_message', text: 'parent later' }] });
    expect(turnOwner(db, old, 3).id).toBe('old');
    db.update(events).set({ createdAt: 'other' }).where(eq(events.sessionId, 'old')).run();
    expect(turnOwner(db, old, 2).id).toBe('old');
    expect(turnOwner(db, old, 9).id).toBe('old');
  });

  it('stops at a fork whose parent is gone', () => {
    const { db } = setup();
    createSession(db, {
      id: 'orphan',
      engine: 'x',
      title: 'x',
      cwd: '/',
      parentId: 'gone',
      kind: 'branch',
      forkedFromSeq: 5,
    });
    expect(turnOwner(db, getSession(db, 'orphan') as Session, 1).id).toBe('orphan');
  });
});
