import type { Node, Session, SessionStatus, StatusCounts, Tree, TreeNode, WorkItem } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { ancestorKeys, collapseOthers, dropMove, findNode, toRows } from '../src/tree/rows.ts';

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
  node: { id, parentId: null, name: `n-${id}`, order: 0, cwd: null, createdAt: 't', archivedAt: null } as Node,
  session: null,
  counts: counts({ working: 1 }),
  workItems,
  children,
});
/** A node holding a chat, or what `more` says. */
const chat = (id: string, children: TreeNode[] = [], more: Partial<Session> = {}): TreeNode => ({
  ...node(id, children),
  session: { id, title: `n-${id}`, status: 'idle', kind: 'main', view: 'chat', ...more } as Session,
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
//     b1 (chat)
//   c
//   chat
//     fork (temp)
//     under-chat
//   shell (terminal)
// d
const tree: Tree = {
  nodes: [
    node(
      'a',
      [
        node('b', [chat('b1')]),
        node('c'),
        chat('chat', [chat('fork', [], { kind: 'temp' }), node('under-chat')], { status: 'working' }),
        chat('shell', [], { view: 'terminal' }),
      ],
      [workItem('w1', { prNumber: 7, prUrl: 'u', prState: 'open', worktreeId: 'wt' })],
    ),
    node('d'),
  ],
};
const keys = (rows: { key: string }[]) => rows.map((r) => r.key);

describe('toRows', () => {
  it('lists each node’s branches, then the nodes under it, depth first', () => {
    expect(keys(toRows(tree, new Set()))).toEqual([
      'node:a',
      'workItem:w1',
      'node:b',
      'node:b1',
      'node:c',
      'node:chat',
      'node:fork',
      'node:under-chat',
      'node:shell',
      'node:d',
    ]);
  });

  it('hides the children of collapsed rows', () => {
    expect(keys(toRows(tree, new Set(['node:a'])))).toEqual(['node:a', 'node:d']);
    expect(keys(toRows(tree, new Set(['node:chat'])))).not.toContain('node:fork');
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
    expect(rows.get('node:chat')).toEqual({
      key: 'node:chat',
      kind: 'node',
      id: 'chat',
      depth: 1,
      label: 'n-chat',
      holds: 'chat',
      status: 'working',
      expanded: true,
      counts: counts({ working: 1 }),
      parentKey: 'node:a',
    });
    expect(rows.get('node:fork')).toMatchObject({ depth: 2, branch: 'temp', parentKey: 'node:chat' });
    // A terminal's status says nothing: the workbench doesn't see what runs in it.
    expect(rows.get('node:shell')).toMatchObject({ holds: 'terminal' });
    expect(rows.get('node:shell')?.status).toBeUndefined();
  });

  it('gives a node a chevron only when something is under it, a git branch included', () => {
    const rows = new Map(toRows(tree, new Set()).map((r) => [r.key, r]));
    for (const key of ['node:c', 'node:b1', 'workItem:w1']) expect(rows.get(key)?.expanded).toBeUndefined();
    const onlyBranch: Tree = { nodes: [node('x', [], [workItem('w')])] };
    expect(toRows(onlyBranch, new Set(['node:x']))[0]?.expanded).toBe(false);
  });

  it('marks forks and research, and only those', () => {
    const marked = { nodes: [chat('k', [], { kind: 'branch' }), chat('r', [], { kind: 'research' }), chat('m')] };
    expect(toRows(marked, new Set()).map((r) => [r.branch, r.research])).toEqual([
      ['branch', undefined],
      [undefined, true],
      [undefined, undefined],
    ]);
  });
});

describe('collapseOthers', () => {
  it('collapses every other row that can be, keeping the chosen one and the rows above it open', () => {
    expect([...collapseOthers(tree, 'node:b', new Set())]).toEqual(['node:chat']);
    expect([...collapseOthers(tree, 'node:d', new Set())]).toEqual(['node:a', 'node:b', 'node:chat']);
  });

  it('leaves the rows below the chosen one as they were', () => {
    expect([...collapseOthers(tree, 'node:a', new Set(['node:chat']))]).toEqual(['node:chat']);
  });

  it('collapses everything for an unknown key', () => {
    expect(collapseOthers(tree, 'nope', new Set()).size).toBe(3);
  });
});

describe('dropMove', () => {
  it('moves a node inside any other, last, whatever either holds', () => {
    expect(dropMove(tree, 'node:d', 'node:a', 'inside')).toEqual({ id: 'd', parentId: 'a', index: 4 });
    expect(dropMove(tree, 'node:d', 'node:shell', 'inside')).toEqual({ id: 'd', parentId: 'shell', index: 0 });
    expect(dropMove(tree, 'node:shell', 'node:chat', 'inside')).toEqual({ id: 'shell', parentId: 'chat', index: 2 });
    expect(dropMove(tree, 'node:fork', 'node:d', 'inside')).toEqual({ id: 'fork', parentId: 'd', index: 0 });
    // Already in it: goes last.
    expect(dropMove(tree, 'node:b', 'node:a', 'inside')).toEqual({ id: 'b', parentId: 'a', index: 3 });
  });

  it('moves a node next to another, at the top level too', () => {
    expect(dropMove(tree, 'node:d', 'node:a', 'before')).toEqual({ id: 'd', parentId: null, index: 0 });
    expect(dropMove(tree, 'node:a', 'node:d', 'after')).toEqual({ id: 'a', parentId: null, index: 1 });
    expect(dropMove(tree, 'node:shell', 'node:c', 'after')).toEqual({ id: 'shell', parentId: 'a', index: 2 });
    expect(dropMove(tree, 'node:b1', 'node:b', 'before')).toEqual({ id: 'b1', parentId: 'a', index: 0 });
  });

  it('never moves anything into itself or below itself', () => {
    expect(dropMove(tree, 'node:a', 'node:b', 'inside')).toBeUndefined();
    expect(dropMove(tree, 'node:a', 'node:under-chat', 'inside')).toBeUndefined();
    expect(dropMove(tree, 'node:a', 'node:c', 'after')).toBeUndefined();
    expect(dropMove(tree, 'node:a', 'node:a', 'inside')).toBeUndefined();
  });

  it('ignores git branches and unknown rows', () => {
    expect(dropMove(tree, 'workItem:w1', 'node:d', 'inside')).toBeUndefined();
    expect(dropMove(tree, 'node:d', 'workItem:w1', 'inside')).toBeUndefined();
    expect(dropMove(tree, 'node:nope', 'node:a', 'inside')).toBeUndefined();
    expect(dropMove(tree, 'node:a', 'node:nope', 'inside')).toBeUndefined();
  });
});

describe('findNode', () => {
  it('finds a node at the top, nested, and under a chat, with what it holds', () => {
    expect(findNode(tree, 'd')?.node.name).toBe('n-d');
    expect(findNode(tree, 'c')?.session).toBeNull();
    expect(findNode(tree, 'under-chat')?.node.name).toBe('n-under-chat');
    expect(findNode(tree, 'shell')?.session?.view).toBe('terminal');
    expect(findNode(tree, 'nope')).toBeUndefined();
  });
});

describe('ancestorKeys', () => {
  it('lists the rows above, nearest first, ignoring what is collapsed', () => {
    expect(ancestorKeys(tree, 'node:fork')).toEqual(['node:chat', 'node:a']);
    expect(ancestorKeys(tree, 'workItem:w1')).toEqual(['node:a']);
    expect(ancestorKeys(tree, 'node:a')).toEqual([]);
    expect(ancestorKeys(tree, 'nope')).toEqual([]);
  });
});
