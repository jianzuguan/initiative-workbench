import type { InboxItem, PluginInboxItem, PluginNode, Tree, TreeNode } from '@iw/shared';
import { inboxView } from '../inbox/view.ts';

/** The tree as plugins see it: a flat list, parents before their children. Pure. */
export function pluginNodes(tree: Tree): PluginNode[] {
  const list: PluginNode[] = [];
  const add = (entry: TreeNode, parentId: string | null) => {
    const { node, session } = entry;
    const id = (node?.id ?? session?.id) as string;
    list.push({
      id,
      parentId,
      kind: session ? (session.kind === 'terminal' ? 'terminal' : 'chat') : 'node',
      title: node?.name ?? session?.title ?? '',
      status: session?.status ?? null,
    });
    for (const child of entry.children) add(child, id);
  };
  for (const entry of [...tree.nodes, ...tree.unsorted.sessions]) add(entry, null);
  return list;
}

/** What is waiting for you now, most urgent first. Snoozed items are left out. Pure. */
export function pluginInbox(items: InboxItem[]): PluginInboxItem[] {
  return inboxView(items).open.map(({ id, sessionId, type, summary, createdAt }) => ({
    id,
    nodeId: sessionId,
    type,
    summary,
    createdAt,
  }));
}

export type Selection = { kind: 'session' | 'node'; id: string };

/** What the app selects when a plugin opens `id`, or undefined when it isn't in the tree. Pure. */
export function selectionFor(tree: Tree, id: string): Selection | undefined {
  const find = (entries: TreeNode[]): Selection | undefined => {
    for (const { node, session, children } of entries) {
      if (node?.id === id || session?.id === id) {
        return session ? { kind: 'session', id: session.id } : { kind: 'node', id };
      }
      const inside = find(children);
      if (inside) return inside;
    }
    return undefined;
  };
  return find([...tree.nodes, ...tree.unsorted.sessions]);
}

/**
 * The page a plugin's frame loads: the runtime (which adds `window.workbench` and the theme) ahead
 * of the plugin's own HTML. Every `<` in the theme is escaped so a value can't end the script. Pure.
 */
export function pluginDocument(html: string, runtime: string, theme: Record<string, string>): string {
  const start = JSON.stringify(theme).replaceAll('<', '\\u003c');
  return `<!doctype html><meta charset="utf-8"><script>${runtime}\n__startWorkbench(${start});</script>${html}`;
}
