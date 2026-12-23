import type { Node, Session, SessionStatus, TreeNode, WorkItem } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { buildTree } from '../src/organization/tree.ts';

const node = (id: string, parentId: string | null = null, more: Partial<Node> = {}): Node => ({
  id,
  parentId,
  name: id,
  order: 0,
  cwd: null,
  createdAt: 't',
  archivedAt: null,
  ...more,
});
const session = (id: string, status: SessionStatus = 'idle') => ({ id, status }) as Session;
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
  entries.map((e) => (e.children.length ? [e.node.id, shape(e.children)] : e.node.id));

describe('buildTree', () => {
  it('nests nodes in their order, whatever they hold', () => {
    const tree = buildTree({
      nodes: [node('b', 'a', { order: 1 }), node('a'), node('c', 'a', { order: 0 }), node('top2', null, { order: 1 })],
      workItems: [],
      sessions: [session('b')],
    });
    expect(shape(tree.nodes)).toEqual([['a', ['c', 'b']], 'top2']);
    expect(tree.nodes[0]?.session).toBeNull();
    expect(tree.nodes[0]?.children.map((c) => c.session?.id)).toEqual([undefined, 'b']);
  });

  it('rolls counts up: a node counts its own chat or terminal and its descendants', () => {
    const tree = buildTree({
      nodes: [node('a'), node('b', 'a', { order: 0 }), node('c', 'a', { order: 1 }), node('d', 'c')],
      workItems: [],
      sessions: [session('b', 'needs_input'), session('c', 'working'), session('d', 'done')],
    });
    const [a] = tree.nodes;
    expect(a?.counts).toMatchObject({ working: 1, needs_input: 1, done: 1, idle: 0 });
    expect(a?.children[0]?.counts).toMatchObject({ needs_input: 1, working: 0 });
    expect(a?.children[1]?.counts).toMatchObject({ working: 1, done: 1, needs_input: 0 });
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

  it('leaves archived nodes out, with everything under them', () => {
    const tree = buildTree({
      nodes: [node('a'), node('gone', 'a', { archivedAt: 't' }), node('inner', 'gone'), node('kept', 'a')],
      workItems: [],
      sessions: [session('inner', 'working')],
    });
    expect(shape(tree.nodes)).toEqual([['a', ['kept']]]);
    expect(tree.nodes[0]?.counts.working).toBe(0);
  });
});
