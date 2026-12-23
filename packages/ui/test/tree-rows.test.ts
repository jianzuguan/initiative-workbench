import type { Node, Session, SessionStatus, StatusCounts, Tree, TreeNode, WorkItem } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { ancestorKeys, collapseOthers, dropMove, findNode, toRows, UNSORTED_KEY } from '../src/tree/rows.ts';

const counts = (over: Partial<Record<SessionStatus, number>> = {}): StatusCounts => ({
  idle: 0,
  working: 0,
  needs_input: 0,
  ready_for_review: 0,
  done: 0,
  failed: 0,
  stopped: 0,
  ...over,
});
const node = (id: string, children: TreeNode[] = [], workItems: WorkItem[] = []): TreeNode => ({
  kind: 'node',
  node: { id, parentId: null, name: `n-${id}`, order: 0, cwd: null, createdAt: 't', archivedAt: null } as Node,
  counts: counts({ working: 1 }),
  workItems,
  children,
});
const session = (
  id: string,
  children: TreeNode[] = [],
  more: Partial<Session> = {},
  status: SessionStatus = 'idle',
): TreeNode => ({
  kind: 'session',
  session: { id, title: `t-${id}`, status, kind: 'main', parentId: null, ...more } as Session,
  counts: counts({ [status]: 1 }),
  workItems: [],
  children,
});
const workItem = (id: string, more: Partial<WorkItem> = {}): WorkItem => ({
  id,
  nodeId: 'a',
  repoId: 'r',
  worktreeId: null,
  branch: `b-${id}`,
  stackedOnWorkItemId: null,
  prNumber: null,
  prUrl: null,
  prState: null,
  prCheckedAt: null,
  order: 0,
  ...more,
});

// a
//   w1 (branch)
//   b
//     s-b
//   c
//   s1
//     fork (temp)
//     under-chat (node)
// d
// Unsorted
//   loose
//   stranded (its place was archived)
const tree: Tree = {
  nodes: [
    node(
      'a',
      [
        node('b', [session('s-b')]),
        node('c'),
        session('s1', [session('fork', [], { kind: 'temp' }), node('under-chat')], {}, 'working'),
      ],
      [workItem('w1', { prNumber: 7, prUrl: 'u', prState: 'open', worktreeId: 'wt' })],
    ),
    node('d'),
  ],
  unsorted: {
    counts: counts({ idle: 2 }),
    sessions: [session('loose'), session('stranded', [], { parentId: 'gone' })],
  },
};
const keys = (rows: { key: string }[]) => rows.map((r) => r.key);

describe('toRows', () => {
  it('lists each node’s branches, then what sits under it, depth first, then Unsorted', () => {
    expect(keys(toRows(tree, new Set()))).toEqual([
      'node:a',
      'workItem:w1',
      'node:b',
      'session:s-b',
      'node:c',
      'session:s1',
      'session:fork',
      'node:under-chat',
      'node:d',
      UNSORTED_KEY,
      'session:loose',
      'session:stranded',
    ]);
  });

  it('hides the children of collapsed rows', () => {
    expect(keys(toRows(tree, new Set(['node:a', UNSORTED_KEY])))).toEqual(['node:a', 'node:d', UNSORTED_KEY]);
    expect(keys(toRows(tree, new Set(['session:s1'])))).toContain('session:s1');
    expect(keys(toRows(tree, new Set(['session:s1'])))).not.toContain('session:fork');
  });

  it('carries what each row needs to draw and act on', () => {
    const rows = new Map(toRows(tree, new Set(['node:b'])).map((r) => [r.key, r]));
    expect(rows.get('node:a')).toEqual({
      key: 'node:a',
      kind: 'node',
      id: 'a',
      depth: 0,
      label: 'n-a',
      expanded: true,
      counts: counts({ working: 1 }),
      parentKey: null,
    });
    expect(rows.get('node:b')).toMatchObject({ depth: 1, expanded: false, parentKey: 'node:a' });
    expect(rows.get('workItem:w1')).toEqual({
      key: 'workItem:w1',
      kind: 'workItem',
      id: 'w1',
      depth: 1,
      label: 'b-w1',
      pr: { prNumber: 7, prUrl: 'u', prState: 'open' },
      worktreeId: 'wt',
      parentKey: 'node:a',
    });
    expect(rows.get('session:s1')).toEqual({
      key: 'session:s1',
      kind: 'session',
      id: 's1',
      depth: 1,
      label: 't-s1',
      status: 'working',
      expanded: true,
      counts: counts({ working: 1 }),
      parentKey: 'node:a',
    });
    expect(rows.get('session:fork')).toMatchObject({ depth: 2, branch: 'temp', parentKey: 'session:s1' });
    expect(rows.get('node:under-chat')).toMatchObject({ depth: 2, parentKey: 'session:s1' });
    expect(rows.get(UNSORTED_KEY)).toEqual({
      key: UNSORTED_KEY,
      kind: 'unsorted',
      id: '',
      depth: 0,
      label: 'Unsorted',
      expanded: true,
      counts: counts({ idle: 2 }),
      parentKey: null,
    });
  });

  it('gives every node a chevron, and a session one only when something is under it', () => {
    const rows = new Map(toRows(tree, new Set()).map((r) => [r.key, r]));
    expect(rows.get('node:c')?.expanded).toBe(true);
    expect(rows.get('session:s-b')?.expanded).toBeUndefined();
    expect(rows.get('workItem:w1')?.expanded).toBeUndefined();
    const onlyBranch: Tree = { nodes: [node('x', [], [workItem('w')])], unsorted: tree.unsorted };
    expect(toRows(onlyBranch, new Set(['node:x'])).find((r) => r.key === 'node:x')?.expanded).toBe(false);
  });

  it('marks forks, terminals, research and stranded sessions, and only those', () => {
    const marked: Tree = {
      nodes: [
        node('n', [
          session('k', [], { kind: 'branch' }),
          session('t', [], { kind: 'terminal' }),
          session('r', [], { kind: 'research' }),
          session('m'),
        ]),
      ],
      unsorted: tree.unsorted,
    };
    const rows = new Map(toRows(marked, new Set()).map((r) => [r.key, r]));
    expect(rows.get('session:k')?.branch).toBe('branch');
    expect(rows.get('session:t')?.terminal).toBe(true);
    expect(rows.get('session:r')?.research).toBe(true);
    for (const key of ['session:m', 'session:t', 'session:r']) expect(rows.get(key)?.branch).toBeUndefined();
    for (const key of ['session:m', 'session:k', 'session:r']) expect(rows.get(key)?.terminal).toBeUndefined();
    for (const key of ['session:m', 'session:k', 'session:t']) expect(rows.get(key)?.research).toBeUndefined();
    for (const key of ['session:m', 'session:loose']) expect(rows.get(key)?.orphaned).toBeUndefined();
    expect(rows.get('session:stranded')?.orphaned).toBe(true);
  });

  it('leaves out an empty Unsorted', () => {
    const empty: Tree = { nodes: [node('a')], unsorted: { counts: counts(), sessions: [] } };
    expect(keys(toRows(empty, new Set()))).toEqual(['node:a']);
  });
});

describe('collapseOthers', () => {
  it('collapses every other row, keeping the chosen one and the rows above it open', () => {
    expect([...collapseOthers(tree, 'node:b', new Set())].sort()).toEqual(
      ['node:c', 'node:d', 'node:under-chat', 'session:s1', UNSORTED_KEY].sort(),
    );
  });

  it('leaves the rows below the chosen one as they were', () => {
    expect(collapseOthers(tree, 'session:s1', new Set(['node:under-chat'])).has('node:under-chat')).toBe(true);
    expect(collapseOthers(tree, 'session:s1', new Set()).has('node:under-chat')).toBe(false);
  });

  it('collapses everything for an unknown key', () => {
    expect(collapseOthers(tree, 'nope', new Set()).size).toBe(7);
  });
});

describe('dropMove', () => {
  it('moves a node inside any node or session, last among its node siblings', () => {
    expect(dropMove(tree, 'node:d', 'node:a', 'inside')).toEqual({ kind: 'node', id: 'd', parentId: 'a', index: 2 });
    expect(dropMove(tree, 'node:d', 'session:s1', 'inside')).toEqual({
      kind: 'node',
      id: 'd',
      parentId: 's1',
      index: 1,
    });
    expect(dropMove(tree, 'node:c', 'node:b', 'inside')).toEqual({ kind: 'node', id: 'c', parentId: 'b', index: 0 });
  });

  it('moves a node next to another node, at the top level too', () => {
    expect(dropMove(tree, 'node:d', 'node:a', 'before')).toEqual({ kind: 'node', id: 'd', parentId: null, index: 0 });
    expect(dropMove(tree, 'node:a', 'node:d', 'after')).toEqual({ kind: 'node', id: 'a', parentId: null, index: 1 });
    expect(dropMove(tree, 'node:d', 'node:c', 'after')).toEqual({ kind: 'node', id: 'd', parentId: 'a', index: 2 });
    expect(dropMove(tree, 'node:d', 'node:b', 'before')).toEqual({ kind: 'node', id: 'd', parentId: 'a', index: 0 });
  });

  it('never moves anything into itself or below itself', () => {
    expect(dropMove(tree, 'node:a', 'node:b', 'inside')).toBeUndefined();
    expect(dropMove(tree, 'node:a', 'node:under-chat', 'inside')).toBeUndefined();
    expect(dropMove(tree, 'node:a', 'node:c', 'after')).toBeUndefined();
    expect(dropMove(tree, 'session:s1', 'node:under-chat', 'inside')).toBeUndefined();
  });

  it('moves a session inside a node, a session or Unsorted, or next to another session', () => {
    expect(dropMove(tree, 'session:loose', 'node:a', 'inside')).toEqual({
      kind: 'session',
      id: 'loose',
      parentId: 'a',
      index: 1,
    });
    expect(dropMove(tree, 'session:s-b', 'session:s1', 'inside')).toEqual({
      kind: 'session',
      id: 's-b',
      parentId: 's1',
      index: 1,
    });
    expect(dropMove(tree, 'session:s1', UNSORTED_KEY, 'inside')).toEqual({
      kind: 'session',
      id: 's1',
      parentId: null,
      index: 1,
    });
    expect(dropMove(tree, 'session:s-b', 'session:s1', 'before')).toEqual({
      kind: 'session',
      id: 's-b',
      parentId: 'a',
      index: 0,
    });
    expect(dropMove(tree, 'session:s1', 'session:loose', 'after')).toEqual({
      kind: 'session',
      id: 's1',
      parentId: null,
      index: 1,
    });
  });

  it('counts only sessions really in Unsorted, not ones left there by an archived place', () => {
    expect(dropMove(tree, 'session:s-b', UNSORTED_KEY, 'inside')?.index).toBe(1);
    expect(dropMove(tree, 'session:s-b', 'session:stranded', 'before')).toBeUndefined();
    const strandedFirst: Tree = {
      nodes: tree.nodes,
      unsorted: { counts: counts(), sessions: [session('stranded', [], { parentId: 'gone' }), session('loose')] },
    };
    expect(dropMove(strandedFirst, 'session:s-b', 'session:loose', 'before')?.index).toBe(0);
  });

  it('moves nothing between kinds, and nothing into Unsorted but sessions', () => {
    expect(dropMove(tree, 'node:d', 'session:s1', 'before')).toBeUndefined();
    expect(dropMove(tree, 'session:s1', 'node:d', 'after')).toBeUndefined();
    expect(dropMove(tree, 'node:d', UNSORTED_KEY, 'inside')).toBeUndefined();
  });

  it('never drags a git branch, a fork or Unsorted, nor drops inside or beside a branch or beside a fork', () => {
    expect(dropMove(tree, 'workItem:w1', 'node:d', 'inside')).toBeUndefined();
    expect(dropMove(tree, 'session:fork', 'node:d', 'inside')).toBeUndefined();
    expect(dropMove(tree, UNSORTED_KEY, 'node:d', 'inside')).toBeUndefined();
    expect(dropMove(tree, 'node:d', 'workItem:w1', 'inside')).toBeUndefined();
    expect(dropMove(tree, 'session:loose', 'session:fork', 'after')).toBeUndefined();
  });

  it('ignores drops on itself and on unknown rows', () => {
    expect(dropMove(tree, 'node:a', 'node:a', 'inside')).toBeUndefined();
    expect(dropMove(tree, 'node:nope', 'node:a', 'inside')).toBeUndefined();
    expect(dropMove(tree, 'node:a', 'node:nope', 'inside')).toBeUndefined();
  });
});

describe('findNode', () => {
  it('finds a top-level node', () => {
    expect(findNode(tree, 'a')?.name).toBe('n-a');
    expect(findNode(tree, 'd')?.name).toBe('n-d');
  });

  it('finds a node nested under nodes and under a chat', () => {
    expect(findNode(tree, 'c')?.name).toBe('n-c');
    expect(findNode(tree, 'under-chat')?.name).toBe('n-under-chat');
  });

  it('finds a node under a chat in Unsorted', () => {
    const loose: Tree = { ...tree, unsorted: { ...tree.unsorted, sessions: [session('x', [node('in-unsorted')])] } };
    expect(findNode(loose, 'in-unsorted')?.name).toBe('n-in-unsorted');
  });

  it('is undefined for a session id or an unknown id', () => {
    expect(findNode(tree, 's1')).toBeUndefined();
    expect(findNode(tree, 'nope')).toBeUndefined();
  });
});

describe('ancestorKeys', () => {
  it('lists the rows above, nearest first, ignoring what is collapsed', () => {
    expect(ancestorKeys(tree, 'session:fork')).toEqual(['session:s1', 'node:a']);
    expect(ancestorKeys(tree, 'node:under-chat')).toEqual(['session:s1', 'node:a']);
    expect(ancestorKeys(tree, 'session:s-b')).toEqual(['node:b', 'node:a']);
  });

  it('reaches Unsorted for a loose session', () => {
    expect(ancestorKeys(tree, 'session:loose')).toEqual([UNSORTED_KEY]);
  });

  it('is empty for a top row or an unknown key', () => {
    expect(ancestorKeys(tree, 'node:a')).toEqual([]);
    expect(ancestorKeys(tree, 'session:nope')).toEqual([]);
  });
});
