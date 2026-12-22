import type { Node, Session, StatusCounts, Tree, TreeNode, WorkItem } from '@iw/shared';
import { rollup } from './rollup.ts';

export type TreeInput = { nodes: Node[]; workItems: WorkItem[]; sessions: Session[] };

const byOrder = <T extends { order: number }>(a: T, b: T) => a.order - b.order;

/**
 * Builds the nested tree with roll-up counts. Pure: callers pass every row.
 * Anything can sit under a node or a session (`parentId`). Under each: its live nodes, then its live sessions, each
 * in their own order. Archived nodes and sessions are left out with everything under them, except that a session
 * whose place was archived (or is missing) goes to Unsorted, so no session is ever unreachable. Sessions under no
 * parent are Unsorted too. A node turned into a terminal is one entry: the node, carrying its live terminal session.
 * A node's counts are its descendants' sessions and its own terminal; a session's include itself.
 */
export function buildTree(input: TreeInput): Tree {
  const nodes = input.nodes.filter((n) => !n.archivedAt).sort(byOrder);
  const sessions = input.sessions.filter((s) => !s.archivedAt).sort(byOrder);
  const shown = new Set<string>();
  const ownTerminals = new Set(nodes.map((n) => n.terminalId));

  const childrenOf = (id: string): TreeNode[] => [
    ...nodes.filter((n) => n.parentId === id).map(nodeEntry),
    ...sessions.filter((s) => s.parentId === id && !ownTerminals.has(s.id)).map(sessionEntry),
  ];
  function nodeEntry(node: Node): TreeNode {
    shown.add(node.id);
    const terminal = sessions.find((s) => s.id === node.terminalId);
    if (terminal) shown.add(terminal.id);
    const children = childrenOf(node.id);
    return {
      kind: 'node',
      node,
      ...(terminal ? { session: terminal } : {}),
      counts: rollup(terminal ? [terminal.status] : [], counts(children)),
      workItems: input.workItems.filter((w) => w.nodeId === node.id).sort(byOrder),
      children,
    };
  }
  function sessionEntry(session: Session): TreeNode {
    shown.add(session.id);
    const children = childrenOf(session.id);
    return { kind: 'session', session, counts: rollup([session.status], counts(children)), workItems: [], children };
  }

  const top = nodes.filter((n) => n.parentId === null).map(nodeEntry);
  // The rest: sessions not reached from the top, each heading its own subtree in Unsorted.
  const unreached = sessions.filter((s) => !shown.has(s.id));
  const unreachedIds = new Set(unreached.map((s) => s.id));
  const unsorted = unreached.filter((s) => !s.parentId || !unreachedIds.has(s.parentId)).map(sessionEntry);
  return { nodes: top, unsorted: { counts: rollup([], counts(unsorted)), sessions: unsorted } };
}

const counts = (entries: TreeNode[]): StatusCounts[] => entries.map((e) => e.counts);
