import type { InboxItem, Node, Session, Tree, TreeNode } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { pluginDocument, pluginInbox, pluginNodes } from '../src/plugins/bridge.ts';

const counts = {} as TreeNode['counts'];
const node = (id: string, children: TreeNode[] = [], view: Session['view'] | null = null): TreeNode => ({
  node: { id, name: `n-${id}` } as Node,
  session: view && ({ id, title: `n-${id}`, view, status: 'working' } as Session),
  counts,
  workItems: [],
  children,
});

const tree: Tree = {
  nodes: [node('a', [node('b'), node('c', [node('fork', [], 'chat')], 'chat')]), node('shell', [], 'terminal')],
};

describe('pluginNodes', () => {
  it('lists the whole tree flat, parents first, with only what plugins may see', () => {
    expect(pluginNodes(tree)).toEqual([
      { id: 'a', parentId: null, kind: 'node', title: 'n-a', status: null },
      { id: 'b', parentId: 'a', kind: 'node', title: 'n-b', status: null },
      { id: 'c', parentId: 'a', kind: 'chat', title: 'n-c', status: 'working' },
      { id: 'fork', parentId: 'c', kind: 'chat', title: 'n-fork', status: 'working' },
      { id: 'shell', parentId: null, kind: 'terminal', title: 'n-shell', status: 'working' },
    ]);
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
