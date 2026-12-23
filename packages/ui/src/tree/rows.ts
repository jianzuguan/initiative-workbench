import type { MoveRequest, Session, StatusCounts, Tree, TreeNode, WorkItem } from '@iw/shared';

export type RowKind = 'node' | 'session' | 'workItem' | 'unsorted';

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
  status?: Session['status'];
  /** For a git branch row: its PR, if GitHub has one for the branch. */
  pr?: Pick<WorkItem, 'prNumber' | 'prUrl' | 'prState'>;
  /** For a git branch row: its open worktree, if it has one. */
  worktreeId?: string | null;
  /** The key of the row this one sits under; null at the top level. */
  parentKey: string | null;
  /** A session shown in Unsorted only because the place it sat in was archived. */
  orphaned?: boolean;
  /** A session forked from the session it sits under: kept (`branch`) or a throwaway (`temp`). */
  branch?: 'branch' | 'temp';
  /** A shell rather than a Claude chat. */
  terminal?: boolean;
  /** Started by "research this" on an inbox item. */
  research?: boolean;
};

export const UNSORTED_KEY = 'unsorted:';

/**
 * Flattens the tree into the rows to draw, skipping the children of collapsed rows. Pure.
 * Under a node: its git branches, then its child nodes, then its sessions (the server's order). Anything can sit
 * under a session too. Unsorted comes last, and only when it holds sessions.
 */
export function toRows(tree: Tree, collapsed: ReadonlySet<string>): Row[] {
  const rows: Row[] = [];
  const add = (entry: TreeNode, depth: number, parentKey: string | null, orphaned = false) => {
    const { session, node } = entry;
    const id = (session?.id ?? node?.id) as string;
    const key = `${entry.kind}:${id}`;
    const row: Row = { key, kind: entry.kind, id, depth, label: '', counts: entry.counts, parentKey };
    if (session) {
      row.label = session.title;
      row.status = session.status;
      if (session.kind === 'branch' || session.kind === 'temp') row.branch = session.kind;
      if (session.kind === 'terminal') row.terminal = true;
      if (session.kind === 'research') row.research = true;
      if (orphaned) row.orphaned = true;
    } else {
      row.label = node?.name ?? '';
    }
    const hasChildren = entry.children.length > 0 || entry.workItems.length > 0;
    // A node can always hold things, so it always has a chevron; a session only once something is under it.
    if (entry.kind === 'node' || hasChildren) row.expanded = !collapsed.has(key);
    rows.push(row);
    if (!row.expanded) return;
    for (const w of entry.workItems) {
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
    for (const child of entry.children) add(child, depth + 1, key);
  };

  for (const entry of tree.nodes) add(entry, 0, null);

  if (tree.unsorted.sessions.length) {
    const expanded = !collapsed.has(UNSORTED_KEY);
    rows.push({
      key: UNSORTED_KEY,
      kind: 'unsorted',
      id: '',
      depth: 0,
      label: 'Unsorted',
      expanded,
      counts: tree.unsorted.counts,
      parentKey: null,
    });
    if (expanded) {
      for (const entry of tree.unsorted.sessions) add(entry, 1, UNSORTED_KEY, entry.session?.parentId != null);
    }
  }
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
 * `inside` puts a node or session last under a node or session (a session also into Unsorted); `before`/`after` put
 * it next to a row of the same kind under the same parent. Nothing goes inside itself. Git branches, forks and
 * Unsorted never move, and nothing lands beside a fork or a session left in Unsorted by an archived place. Pure.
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
  if (!dragged || !target || dragged.key === target.key) return undefined;
  if (dragged.kind !== 'node' && dragged.kind !== 'session') return undefined;
  if (dragged.branch) return undefined;
  const kind = dragged.kind;
  const within = (row: Row | undefined): boolean =>
    !!row && (row.key === dragged.key || within(row.parentKey ? byKey.get(row.parentKey) : undefined));
  // The server counts only sessions really placed under a parent, not ones left in Unsorted by an archived place.
  const under = (parentKey: string | null) =>
    rows.filter((r) => r.parentKey === parentKey && r.kind === kind && r.key !== dragged.key && !r.orphaned);
  const idOf = (key: string | null) => {
    const row = key ? byKey.get(key) : undefined;
    return !row || row.kind === 'unsorted' ? null : row.id;
  };

  if (position === 'inside') {
    const allowed =
      target.kind === 'node' || target.kind === 'session' || (target.kind === 'unsorted' && kind === 'session');
    if (!allowed || within(target)) return undefined;
    return { kind, id: dragged.id, parentId: idOf(target.key), index: under(target.key).length };
  }

  if (target.kind !== kind || target.orphaned || target.branch || within(target)) return undefined;
  const index = under(target.parentKey).findIndex((r) => r.key === target.key) + (position === 'after' ? 1 : 0);
  return { kind, id: dragged.id, parentId: idOf(target.parentKey), index };
}

/** The generic node with this id, wherever it sits (under a node, a session or in Unsorted), or undefined. Pure. */
export function findNode(tree: Tree, id: string): TreeNode['node'] {
  const search = (entries: TreeNode[]): TreeNode['node'] => {
    for (const entry of entries) {
      if (entry.node?.id === id) return entry.node;
      const found = search(entry.children);
      if (found) return found;
    }
    return undefined;
  };
  return search([...tree.nodes, ...tree.unsorted.sessions]);
}

/** The keys of the rows above `key`, nearest first, as if nothing were collapsed; empty for a top row or an unknown key. Pure. */
export function ancestorKeys(tree: Tree, key: string): string[] {
  const byKey = new Map(toRows(tree, new Set()).map((r) => [r.key, r]));
  const keys: string[] = [];
  for (let parent = byKey.get(key)?.parentKey; parent; parent = byKey.get(parent)?.parentKey) keys.push(parent);
  return keys;
}
