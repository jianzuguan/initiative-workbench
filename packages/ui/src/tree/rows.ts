import type { MoveRequest, Session, StatusCounts, Tree, TreeNode, WorkItem } from '@iw/shared';

export type RowKind = 'node' | 'workItem';

/** One visible line of the tree panel. */
export type Row = {
  /** Unique across the tree: `<kind>:<id>`. Also the key for remembering what is collapsed. */
  key: string;
  kind: RowKind;
  id: string;
  depth: number;
  label: string;
  /** Undefined for rows without children; otherwise whether the children are shown. */
  expanded?: boolean;
  counts?: StatusCounts;
  /** What the node holds; undefined for a node holding nothing yet. */
  holds?: Session['view'];
  /** How the chat it holds is doing. */
  status?: Session['status'];
  /** For a git branch row: its PR, if GitHub has one for the branch. */
  pr?: Pick<WorkItem, 'prNumber' | 'prUrl' | 'prState'>;
  /** For a git branch row: its open worktree, if it has one. */
  worktreeId?: string | null;
  /** The key of the row this one sits under; null at the top level. */
  parentKey: string | null;
  /** A chat forked from another: kept (`branch`) or a throwaway (`temp`). */
  branch?: 'branch' | 'temp';
  /** Started by "research this" on an inbox item. */
  research?: boolean;
};

/**
 * Flattens the tree into the rows to draw, skipping the children of collapsed rows. Pure.
 * Under a node: its git branches, then its child nodes in the server's order.
 */
export function toRows(tree: Tree, collapsed: ReadonlySet<string>): Row[] {
  const rows: Row[] = [];
  const add = ({ node, session, counts, workItems, children }: TreeNode, depth: number, parentKey: string | null) => {
    const key = `node:${node.id}`;
    const row: Row = { key, kind: 'node', id: node.id, depth, label: node.name, counts, parentKey };
    if (session) {
      row.holds = session.view;
      if (session.view === 'chat') row.status = session.status;
      if (session.kind === 'branch' || session.kind === 'temp') row.branch = session.kind;
      if (session.kind === 'research') row.research = true;
    }
    if (children.length || workItems.length) row.expanded = !collapsed.has(key);
    rows.push(row);
    if (!row.expanded) return;
    for (const w of workItems) {
      rows.push({
        key: `workItem:${w.id}`,
        kind: 'workItem',
        id: w.id,
        depth: depth + 1,
        label: w.branch,
        pr: { prNumber: w.prNumber, prUrl: w.prUrl, prState: w.prState },
        worktreeId: w.worktreeId,
        parentKey: key,
      });
    }
    for (const child of children) add(child, depth + 1, key);
  };
  for (const entry of tree.nodes) add(entry, 0, null);
  return rows;
}

/**
 * "Collapse others": opens `key` and the rows above it, collapses every other row, and leaves
 * the rows below `key` as they were. Pure.
 */
export function collapseOthers(tree: Tree, key: string, collapsed: ReadonlySet<string>): Set<string> {
  const rows = toRows(tree, new Set());
  const keep = new Set<string>();
  const index = rows.findIndex((r) => r.key === key);
  if (index >= 0) {
    const self = rows[index] as Row;
    keep.add(key);
    let depth = self.depth;
    for (let i = index - 1; i >= 0 && depth > 0; i--) {
      const row = rows[i] as Row;
      if (row.depth < depth) {
        keep.add(row.key);
        depth = row.depth;
      }
    }
    for (let i = index + 1; i < rows.length && (rows[i] as Row).depth > self.depth; i++) {
      const row = rows[i] as Row;
      if (!collapsed.has(row.key)) keep.add(row.key);
    }
  }
  return new Set(rows.filter((r) => r.expanded !== undefined && !keep.has(r.key)).map((r) => r.key));
}

export type DropPosition = 'before' | 'after' | 'inside';

/**
 * What dropping `draggedKey` on `targetKey` means, as a `POST /api/move`, or undefined when the drop isn't allowed.
 * `inside` puts a node last under a node; `before`/`after` put it next to one. Nothing goes inside itself, and git
 * branches never move. Pure.
 */
export function dropMove(
  tree: Tree,
  draggedKey: string,
  targetKey: string,
  position: DropPosition,
): MoveRequest | undefined {
  const rows = toRows(tree, new Set());
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const dragged = byKey.get(draggedKey);
  const target = byKey.get(targetKey);
  if (dragged?.kind !== 'node' || target?.kind !== 'node') return undefined;
  if (target.key === dragged.key || ancestorKeys(tree, target.key).includes(dragged.key)) return undefined;
  const parentKey = position === 'inside' ? target.key : target.parentKey;
  const siblings = rows.filter((r) => r.kind === 'node' && r.parentKey === parentKey && r.key !== dragged.key);
  const index =
    position === 'inside'
      ? siblings.length
      : siblings.findIndex((r) => r.key === target.key) + (position === 'after' ? 1 : 0);
  return { id: dragged.id, parentId: parentKey ? (byKey.get(parentKey) as Row).id : null, index };
}

/** The node with this id, wherever it sits, or undefined. Pure. */
export function findNode(tree: Tree, id: string): TreeNode | undefined {
  const search = (entries: TreeNode[]): TreeNode | undefined => {
    for (const entry of entries) {
      const found = entry.node.id === id ? entry : search(entry.children);
      if (found) return found;
    }
    return undefined;
  };
  return search(tree.nodes);
}

/** The keys of the rows above `key`, nearest first, as if nothing were collapsed; empty for a top row or an unknown key. Pure. */
export function ancestorKeys(tree: Tree, key: string): string[] {
  const byKey = new Map(toRows(tree, new Set()).map((r) => [r.key, r]));
  const keys: string[] = [];
  for (let parent = byKey.get(key)?.parentKey; parent; parent = byKey.get(parent)?.parentKey) keys.push(parent);
  return keys;
}
