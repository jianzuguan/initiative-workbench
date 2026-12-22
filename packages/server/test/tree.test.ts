import type { Node, Session, SessionStatus, TreeNode, WorkItem } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { buildTree } from '../src/organization/tree.ts';

const node = (id: string, parentId: string | null = null, more: Partial<Node> = {}): Node => ({
  id,
  parentId,
  name: id,
  order: 0,
  cwd: null,
  terminalId: null,
  createdAt: 't',
  archivedAt: null,
  ...more,
});
const session = (id: string, parentId: string | null, status: SessionStatus = 'idle', more: Partial<Session> = {}) =>
  ({ id, parentId, status, order: 0, archivedAt: null, kind: 'main', ...more }) as Session;
const workItem = (id: string, nodeId: string, order = 0): WorkItem => ({
  id,
  nodeId,
  repoId: 'r',
  worktreeId: null,
  branch: id,
  stackedOnWorkItemId: null,
  prNumber: null,
  prUrl: null,
  prState: null,
  prCheckedAt: null,
  order,
});

/** The tree as ids, e.g. ['a', ['b', 's1']], to compare shapes at a glance. */
const shape = (entries: TreeNode[]): unknown[] =>
  entries.map((e) => {
    const id = e.kind === 'node' ? e.node?.id : e.session?.id;
    return e.children.length ? [id, shape(e.children)] : id;
  });

describe('buildTree', () => {
  it('nests nodes in nodes, nodes first, then sessions, each in their order', () => {
    const tree = buildTree({
      nodes: [node('b', 'a', { order: 1 }), node('a'), node('c', 'a', { order: 0 }), node('top2', null, { order: 1 })],
      workItems: [],
      sessions: [session('s2', 'a', 'idle', { order: 1 }), session('s1', 'a', 'idle', { order: 0 })],
    });
    expect(shape(tree.nodes)).toEqual([['a', ['c', 'b', 's1', 's2']], 'top2']);
    expect(tree.nodes[0]?.kind).toBe('node');
    expect(tree.nodes[0]?.children[2]?.kind).toBe('session');
  });

  it('lets anything sit under a session, forks and nodes alike', () => {
    const tree = buildTree({
      nodes: [node('a'), node('under-chat', 's1')],
      workItems: [],
      sessions: [session('s1', 'a'), session('fork', 's1', 'idle', { kind: 'branch' }), session('deep', 'under-chat')],
    });
    expect(shape(tree.nodes)).toEqual([['a', [['s1', [['under-chat', ['deep']], 'fork']]]]]);
  });

  it('rolls counts up: a session counts itself, a node its descendants', () => {
    const tree = buildTree({
      nodes: [node('a'), node('b', 'a')],
      workItems: [],
      sessions: [session('s1', 'a', 'working'), session('s2', 'b', 'needs_input'), session('s3', 's1', 'done')],
    });
    const [a] = tree.nodes;
    expect(a?.counts).toMatchObject({ working: 1, needs_input: 1, done: 1, idle: 0 });
    expect(a?.children[0]?.counts).toMatchObject({ needs_input: 1, working: 0 });
    expect(a?.children[1]?.counts).toMatchObject({ working: 1, done: 1, needs_input: 0 });
  });

  it('draws a node turned into a terminal as one entry, in the node place, counting its terminal', () => {
    const tree = buildTree({
      nodes: [node('a', null, { terminalId: 't' }), node('inner', 'a')],
      workItems: [workItem('w', 'a')],
      sessions: [session('chat', 'a', 'working'), session('t', 'a', 'idle', { kind: 'terminal' })],
    });
    expect(shape(tree.nodes)).toEqual([['a', ['inner', 'chat']]]);
    expect(tree.nodes[0]).toMatchObject({ kind: 'node', session: { id: 't' }, workItems: [{ id: 'w' }] });
    expect(tree.nodes[0]?.counts).toMatchObject({ idle: 1, working: 1 });
    expect(tree.unsorted.sessions).toEqual([]);
  });

  it('draws the node plain once its terminal is archived, and keeps a terminal whose place was archived', () => {
    const nodes = [node('gone', null, { archivedAt: 't' }), node('a', 'gone', { terminalId: 't' })];
    const live = session('t', 'a', 'idle', { kind: 'terminal' });
    expect(shape(buildTree({ nodes, workItems: [], sessions: [live] }).unsorted.sessions)).toEqual(['t']);
    const plain = buildTree({
      nodes: [node('a', null, { terminalId: 't' })],
      workItems: [],
      sessions: [{ ...live, archivedAt: 't' }],
    });
    expect(shape(plain.nodes)).toEqual(['a']);
    expect(plain.nodes[0]).not.toHaveProperty('session');
  });

  it('puts git branches on their node, in order', () => {
    const tree = buildTree({
      nodes: [node('a'), node('b')],
      workItems: [workItem('w2', 'a', 1), workItem('w1', 'a', 0), workItem('wb', 'b')],
      sessions: [],
    });
    expect(tree.nodes[0]?.workItems.map((w) => w.id)).toEqual(['w1', 'w2']);
    expect(tree.nodes[1]?.workItems.map((w) => w.id)).toEqual(['wb']);
  });

  it('puts sessions under no parent in Unsorted, with their children and counts', () => {
    const tree = buildTree({
      nodes: [],
      workItems: [],
      sessions: [
        session('b', null, 'idle', { order: 1 }),
        session('a', null, 'working', { order: 0 }),
        session('fork', 'a', 'done'),
      ],
    });
    expect(tree.nodes).toEqual([]);
    expect(shape(tree.unsorted.sessions)).toEqual([['a', ['fork']], 'b']);
    expect(tree.unsorted.counts).toMatchObject({ working: 1, done: 1, idle: 1 });
  });

  it('leaves archived nodes and sessions out, and moves sessions under an archived node to Unsorted', () => {
    const tree = buildTree({
      nodes: [node('a'), node('gone', 'a', { archivedAt: 't' }), node('inner', 'gone')],
      workItems: [],
      sessions: [
        session('kept', 'a'),
        session('archived', 'a', 'idle', { archivedAt: 't' }),
        session('stranded', 'inner'),
        session('under-stranded', 'stranded'),
        session('missing-parent', 'nope'),
      ],
    });
    expect(shape(tree.nodes)).toEqual([['a', ['kept']]]);
    expect(shape(tree.unsorted.sessions)).toEqual([['stranded', ['under-stranded']], 'missing-parent']);
  });

  it('shows a fork of an archived session in Unsorted', () => {
    const tree = buildTree({
      nodes: [],
      workItems: [],
      sessions: [session('p', null, 'idle', { archivedAt: 't' }), session('fork', 'p', 'idle', { kind: 'branch' })],
    });
    expect(shape(tree.unsorted.sessions)).toEqual(['fork']);
  });
});
