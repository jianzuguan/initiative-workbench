import type { Node, Session, StatusCounts, Tree, TreeNode, WorkItem } from '@iw/shared';
import { rollup } from './rollup.ts';

export type TreeInput = { nodes: Node[]; workItems: WorkItem[]; sessions: Session[] };

const byOrder = <T extends { order: number }>(a: T, b: T) => a.order - b.order;

/**
 * Builds the nested tree with roll-up counts. Pure: callers pass every row.
 * Every entry is a node, with the chat or terminal it holds, if any. Archived nodes are left out with everything
 * under them. A node's counts are its own session's and its descendants'.
 */
export function buildTree(input: TreeInput): Tree {
  const nodes = input.nodes.filter((n) => !n.archivedAt).sort(byOrder);
  const sessions = new Map(input.sessions.map((s) => [s.id, s]));
  const under = (parentId: string | null): TreeNode[] => nodes.filter((n) => n.parentId === parentId).map(entry);
  function entry(node: Node): TreeNode {
    const session = sessions.get(node.id) ?? null;
    const children = under(node.id);
    return {
      node,
      session,
      counts: rollup(
        session ? [session.status] : [],
        children.map((c): StatusCounts => c.counts),
      ),
      workItems: input.workItems.filter((w) => w.nodeId === node.id).sort(byOrder),
      children,
    };
  }
  return { nodes: under(null) };
}
