import type { InboxItem, Node, Session, Tree, TreeNode } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { pluginDocument, pluginInbox, pluginNodes, selectionFor } from '../src/plugins/bridge.ts';

const counts = {} as TreeNode['counts'];
const node = (id: string, children: TreeNode[] = [], session?: Session): TreeNode => ({
  kind: 'node',
  node: { id, name: `n-${id}` } as Node,
  ...(session ? { session } : {}),
  counts,
  workItems: [],
  children,
});
const session = (id: string, kind: Session['kind'] = 'main'): Session =>
  ({ id, title: `t-${id}`, kind, status: 'working' }) as Session;
const chat = (id: string, children: TreeNode[] = [], kind?: Session['kind']): TreeNode => ({
  kind: 'session',
  session: session(id, kind),
  counts,
  workItems: [],
  children,
});

const tree: Tree = {
  nodes: [node('a', [node('b'), chat('c', [chat('fork', [], 'branch')])])],
  unsorted: { counts, sessions: [chat('shell', [], 'terminal')] },
};

describe('pluginNodes', () => {
  it('lists the whole tree flat, parents first, with only what plugins may see', () => {
    expect(pluginNodes(tree)).toEqual([
      { id: 'a', parentId: null, kind: 'node', title: 'n-a', status: null },
      { id: 'b', parentId: 'a', kind: 'node', title: 'n-b', status: null },
      { id: 'c', parentId: 'a', kind: 'chat', title: 't-c', status: 'working' },
      { id: 'fork', parentId: 'c', kind: 'chat', title: 't-fork', status: 'working' },
      { id: 'shell', parentId: null, kind: 'terminal', title: 't-shell', status: 'working' },
    ]);
  });
});

describe('selectionFor', () => {
  it('opens a node, a nested chat, and one in Unsorted', () => {
    expect(selectionFor(tree, 'b')).toEqual({ kind: 'node', id: 'b' });
    expect(selectionFor(tree, 'fork')).toEqual({ kind: 'session', id: 'fork' });
    expect(selectionFor(tree, 'shell')).toEqual({ kind: 'session', id: 'shell' });
  });

  it('opens nothing for an id that is not in the tree', () => {
    expect(selectionFor(tree, 'gone')).toBeUndefined();
  });
});

describe('pluginInbox', () => {
  it('gives open items, most urgent first, without their payload', () => {
    const item = (id: string, type: InboxItem['type'], state: InboxItem['state'] = 'open'): InboxItem => ({
      id,
      sessionId: `s-${id}`,
      type,
      summary: `about ${id}`,
      payload: { type: 'review' },
      state,
      snoozedUntil: null,
      createdAt: '2026-01-01',
      research: null,
    });
    const items = [item('done', 'review'), item('ask', 'question'), item('later', 'error', 'snoozed')];
    expect(pluginInbox(items)).toEqual([
      { id: 'ask', nodeId: 's-ask', type: 'question', summary: 'about ask', createdAt: '2026-01-01' },
      { id: 'done', nodeId: 's-done', type: 'review', summary: 'about done', createdAt: '2026-01-01' },
    ]);
  });
});

describe('pluginDocument', () => {
  it('runs the runtime with the theme before the plugin page', () => {
    expect(pluginDocument('<p>hi</p>', 'RUNTIME', { '--background': '#000' })).toBe(
      '<!doctype html><meta charset="utf-8"><script>RUNTIME\n__startWorkbench({"--background":"#000"});</script><p>hi</p>',
    );
  });

  it('keeps a theme value from ending the script', () => {
    const page = pluginDocument('', '', { '--a': '</script><b>', '--b': '<' });
    expect(page.match(/<\/script>/g)).toHaveLength(1);
    expect(page).toContain('\\u003c/script>\\u003cb>');
  });
});
