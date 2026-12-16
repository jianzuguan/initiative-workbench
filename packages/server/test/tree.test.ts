import type { Feature, Group, Initiative, Session, SessionStatus, WorkItem } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { buildTree } from '../src/organization/tree.ts';

const initiative = (id: string, order = 0, archivedAt: string | null = null): Initiative => ({
  id,
  slug: id,
  name: id,
  description: '',
  order,
  cwd: `/w/${id}`,
  createdAt: 't',
  archivedAt,
});
const group = (id: string, initiativeId: string, parentGroupId: string | null = null, order = 0): Group => ({
  id,
  initiativeId,
  parentGroupId,
  name: id,
  order,
  archivedAt: null,
});
const feature = (id: string, initiativeId: string, statusOverride: Feature['statusOverride'] = null): Feature => ({
  id,
  initiativeId,
  directionId: null,
  name: id,
  description: '',
  order: 0,
  statusOverride,
  createdAt: 't',
  closedAt: null,
});
const workItem = (id: string, featureId: string, prState: WorkItem['prState']): WorkItem => ({
  id,
  featureId,
  repoId: 'r',
  worktreeId: null,
  branch: id,
  stackedOnWorkItemId: null,
  prNumber: null,
  prUrl: null,
  prState,
  prCheckedAt: null,
  order: 0,
});
const session = (id: string, status: SessionStatus, place: Partial<Session> = {}): Session => ({
  id,
  engine: 'fake',
  engineSessionId: null,
  title: id,
  cwd: '/',
  status,
  createdAt: 't',
  closedAt: null,
  initiativeId: null,
  groupId: null,
  featureId: null,
  workItemId: null,
  directionId: null,
  kind: 'main',
  parentSessionId: null,
  archivedAt: null,
  order: 0,
  ...place,
});

describe('buildTree', () => {
  it('leaves out archived sessions and keeps branches beside their parent, uncounted if archived', () => {
    const tree = buildTree({
      directions: [],
      initiatives: [initiative('i')],
      groups: [],
      features: [],
      workItems: [],
      sessions: [
        session('p', 'idle', { initiativeId: 'i' }),
        session('b', 'working', { initiativeId: 'i', parentSessionId: 'p', kind: 'branch' }),
        session('old', 'failed', { initiativeId: 'i', archivedAt: 't' }),
        session('loose', 'failed', { archivedAt: 't' }),
      ],
    });
    expect(tree.initiatives[0]?.sessions.map((s) => s.id)).toEqual(['p', 'b']);
    expect(tree.initiatives[0]?.counts).toMatchObject({ idle: 1, working: 1, failed: 0 });
    expect(tree.unsorted.sessions).toEqual([]);
  });

  it('puts sessions with no initiative in Unsorted', () => {
    const tree = buildTree({
      directions: [],
      initiatives: [],
      groups: [],
      features: [],
      workItems: [],
      sessions: [session('a', 'idle'), session('b', 'working')],
    });
    expect(tree.initiatives).toEqual([]);
    expect(tree.unsorted.sessions.map((s) => s.id)).toEqual(['a', 'b']);
    expect(tree.unsorted.counts).toMatchObject({ idle: 1, working: 1 });
  });

  it('nests groups, places sessions under feature > group > initiative, and rolls counts up', () => {
    const tree = buildTree({
      directions: [],
      initiatives: [initiative('i')],
      groups: [group('g1', 'i'), group('g2', 'i', 'g1')],
      features: [feature('f', 'i')],
      workItems: [workItem('w', 'f', 'open')],
      sessions: [
        session('top', 'idle', { initiativeId: 'i' }),
        session('inG1', 'working', { initiativeId: 'i', groupId: 'g1' }),
        session('inG2', 'needs_input', { initiativeId: 'i', groupId: 'g2' }),
        session('inF', 'ready_for_review', { initiativeId: 'i', groupId: 'g1', featureId: 'f' }),
      ],
    });
    const [i] = tree.initiatives;
    expect(i?.sessions.map((s) => s.id)).toEqual(['top']);
    const g1 = i?.groups[0];
    expect(g1?.sessions.map((s) => s.id)).toEqual(['inG1']);
    expect(g1?.groups[0]?.sessions.map((s) => s.id)).toEqual(['inG2']);
    expect(g1?.counts).toMatchObject({ working: 1, needs_input: 1, ready_for_review: 0 });
    expect(i?.features[0]).toMatchObject({ status: 'in_review', counts: { ready_for_review: 1 } });
    expect(i?.features[0]?.workItems.map((w) => w.id)).toEqual(['w']);
    expect(i?.counts).toMatchObject({ idle: 1, working: 1, needs_input: 1, ready_for_review: 1 });
    expect(tree.unsorted.sessions).toEqual([]);
  });

  it('derives feature status from its sessions, unless overridden', () => {
    const tree = buildTree({
      directions: [],
      initiatives: [initiative('i')],
      groups: [],
      features: [feature('f1', 'i'), feature('f2', 'i', 'merged')],
      workItems: [],
      sessions: [
        session('s1', 'needs_input', { initiativeId: 'i', featureId: 'f1' }),
        session('s2', 'working', { initiativeId: 'i', featureId: 'f2' }),
      ],
    });
    expect(tree.initiatives[0]?.features.map((f) => f.status)).toEqual(['needs_input', 'merged']);
  });

  it('sorts by order and leaves out archived initiatives and groups', () => {
    const tree = buildTree({
      directions: [],
      initiatives: [initiative('b', 1), initiative('a', 0), initiative('gone', 2, 't')],
      groups: [group('g2', 'a', null, 1), group('g1', 'a', null, 0), { ...group('old', 'a'), archivedAt: 't' }],
      features: [],
      workItems: [],
      sessions: [session('hidden', 'idle', { initiativeId: 'a', groupId: 'old' })],
    });
    expect(tree.initiatives.map((i) => i.initiative.id)).toEqual(['a', 'b']);
    expect(tree.initiatives[0]?.groups.map((g) => g.group.id)).toEqual(['g1', 'g2']);
    expect(tree.initiatives[0]?.counts.idle).toBe(0);
  });

  it('moves sessions whose place was archived to Unsorted, so they stay reachable', () => {
    const tree = buildTree({
      directions: [],
      initiatives: [initiative('a'), initiative('gone', 1, 't')],
      groups: [{ ...group('old', 'a'), archivedAt: 't' }, group('inner', 'a', 'old'), group('kept', 'a')],
      features: [feature('f', 'gone')],
      workItems: [],
      sessions: [
        session('in-old', 'working', { initiativeId: 'a', groupId: 'old' }),
        session('in-inner', 'idle', { initiativeId: 'a', groupId: 'inner' }),
        session('in-gone', 'needs_input', { initiativeId: 'gone' }),
        session('in-gone-feature', 'idle', { initiativeId: 'gone', featureId: 'f' }),
        session('in-kept', 'idle', { initiativeId: 'a', groupId: 'kept' }),
        session('loose', 'idle'),
      ],
    });
    expect(tree.unsorted.sessions.map((s) => s.id).sort()).toEqual([
      'in-gone',
      'in-gone-feature',
      'in-inner',
      'in-old',
      'loose',
    ]);
    expect(tree.unsorted.counts).toMatchObject({ working: 1, needs_input: 1, idle: 3 });
    expect(tree.initiatives[0]?.groups[0]?.sessions.map((s) => s.id)).toEqual(['in-kept']);
  });
});
