import { describe, expect, it } from 'vitest';
import { openDb } from '../src/db/open.ts';
import { archiveSession, createBranch, keepBranch, restoreSession } from '../src/store/branch.ts';
import { appendEvents, listEvents } from '../src/store/events.ts';
import { createFeature } from '../src/store/features.ts';
import { createInitiative } from '../src/store/initiatives.ts';
import { moveNode } from '../src/store/move.ts';
import { createSession, getSession, sessionSubtree, siblingSessions } from '../src/store/sessions.ts';

function setup() {
  const db = openDb(':memory:');
  createInitiative(db, { id: 'i', slug: 'i', name: 'i', description: '', cwd: '/i', order: 0 });
  createFeature(db, { id: 'f', initiativeId: 'i', name: 'f', description: '', order: 0 });
  const parent = createSession(db, {
    id: 'p',
    engine: 'claude-sdk',
    title: 'parent',
    cwd: '/work',
    initiativeId: 'i',
    featureId: 'f',
    engineSessionId: 'e-p',
  });
  appendEvents(db, 'p', { bodies: [{ type: 'user_message', text: 'hi' }] });
  appendEvents(db, 'p', { raw: { engine: 'claude-sdk', json: {} }, bodies: [{ type: 'final', result: 'success' }] });
  const branch = (id: string, from = parent, temporary = false) =>
    createBranch(db, getSession(db, from.id) ?? from, { id, engineSessionId: `e-${id}`, title: id, temporary });
  return { db, parent, branch };
}

describe('createBranch', () => {
  it('makes a child in the parent’s place and folder, with the forked engine id', () => {
    const { branch } = setup();
    expect(branch('b')).toMatchObject({
      id: 'b',
      engine: 'claude-sdk',
      engineSessionId: 'e-b',
      cwd: '/work',
      initiativeId: 'i',
      groupId: null,
      featureId: 'f',
      kind: 'branch',
      parentSessionId: 'p',
      status: 'idle',
      archivedAt: null,
      order: 0,
    });
  });

  it('copies the parent’s history with the same sequence numbers', () => {
    const { db, branch } = setup();
    branch('b');
    expect(listEvents(db, 'b').map((e) => [e.seq, e.body.type])).toEqual([
      [1, 'user_message'],
      [2, 'final'],
    ]);
    // New events carry on after the copied ones; the parent is untouched.
    expect(appendEvents(db, 'b', { bodies: [{ type: 'user_message', text: 'more' }] })[0]?.seq).toBe(3);
    expect(listEvents(db, 'p')).toHaveLength(2);
  });

  it('numbers branches after their siblings and marks temporary ones', () => {
    const { branch } = setup();
    expect(branch('b1').order).toBe(0);
    expect(branch('b2', undefined, true)).toMatchObject({ order: 1, kind: 'temp' });
  });

  it('keeps branches and archived sessions out of their place’s ordering', () => {
    const { db, branch } = setup();
    branch('b');
    createSession(db, { id: 'gone', engine: 'x', title: 'x', cwd: '/', initiativeId: 'i', featureId: 'f' });
    archiveSession(db, 'gone', 't');
    expect(
      siblingSessions(db, { initiativeId: 'i', directionId: null, groupId: null, featureId: 'f' }).map((s) => s.id),
    ).toEqual(['p']);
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
    const place = { initiativeId: 'i', featureId: 'f' };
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

  it('moves branches with their parent and refuses to move a branch on its own', () => {
    const { db, branch } = setup();
    const b = branch('b');
    branch('c', b);
    expect(moveNode(db, { kind: 'session', id: 'b', parentId: 'i', index: 0 })).toEqual({
      ok: false,
      status: 400,
      error: 'A branch stays under the session it came from',
    });
    expect(moveNode(db, { kind: 'session', id: 'p', parentId: 'i', index: 0 })).toEqual({ ok: true });
    for (const id of ['p', 'b', 'c']) {
      expect(getSession(db, id)).toMatchObject({ initiativeId: 'i', featureId: null, workItemId: null });
    }
  });
});
