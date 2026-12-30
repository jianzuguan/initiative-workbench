import type { InboxItem, PluginInboxItem, PluginNode, Tree, TreeNode } from '@iw/shared';
import { inboxView } from '../inbox/view.ts';

/** The tree as plugins see it: a flat list, parents before their children. Pure. */
export function pluginNodes(tree: Tree): PluginNode[] {
  const list: PluginNode[] = [];
  const add = ({ node, session, children }: TreeNode, parentId: string | null) => {
    list.push({
      id: node.id,
      parentId,
      kind: session?.view ?? 'node',
      title: node.name,
      status: session?.status ?? null,
    });
    for (const child of children) add(child, node.id);
  };
  for (const entry of tree.nodes) add(entry, null);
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

/**
 * The page a plugin's frame loads: the runtime (which adds `window.workbench` and the theme) ahead
 * of the plugin's own HTML. Every `<` in the theme is escaped so a value can't end the script. Pure.
 */
export function pluginDocument(html: string, runtime: string, theme: Record<string, string>): string {
  const start = JSON.stringify(theme).replaceAll('<', '\\u003c');
  return `<!doctype html><meta charset="utf-8"><script>${runtime}\n__startWorkbench(${start});</script>${html}`;
}
