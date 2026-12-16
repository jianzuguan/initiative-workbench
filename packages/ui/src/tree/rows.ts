import type { FeatureStatus, Session, StatusCounts, Tree, TreeGroup } from '@iw/shared';

export type NodeKind = 'initiative' | 'group' | 'feature' | 'session' | 'unsorted';

/** One visible line of the initiative tree. */
export type Row = {
  /** Unique across the tree: `<kind>:<id>`. Also the key for remembering what is collapsed. */
  key: string;
  kind: NodeKind;
  id: string;
  depth: number;
  label: string;
  /** Undefined for sessions (leaves); otherwise whether the node's children are shown. */
  expanded?: boolean;
  counts?: StatusCounts;
  status?: Session['status'];
  featureStatus?: FeatureStatus;
  /** The initiative this row belongs to (null for Unsorted), for creating things under it. */
  initiativeId: string | null;
};

export const UNSORTED_KEY = 'unsorted:';

/**
 * Flattens the tree into the rows to draw, skipping the children of collapsed nodes. Pure.
 * Under an initiative: groups, then features, then its own sessions. Unsorted comes last,
 * and only when it holds sessions.
 */
export function toRows(tree: Tree, collapsed: ReadonlySet<string>): Row[] {
  const rows: Row[] = [];
  const open = (key: string) => !collapsed.has(key);
  const sessions = (list: Session[], depth: number, initiativeId: string | null) => {
    for (const s of list) {
      rows.push({
        key: `session:${s.id}`,
        kind: 'session',
        id: s.id,
        depth,
        label: s.title,
        status: s.status,
        initiativeId,
      });
    }
  };
  const group = (node: TreeGroup, depth: number, initiativeId: string) => {
    const key = `group:${node.group.id}`;
    const expanded = open(key);
    rows.push({
      key,
      kind: 'group',
      id: node.group.id,
      depth,
      label: node.group.name,
      expanded,
      counts: node.counts,
      initiativeId,
    });
    if (!expanded) return;
    for (const child of node.groups) group(child, depth + 1, initiativeId);
    sessions(node.sessions, depth + 1, initiativeId);
  };

  for (const node of tree.initiatives) {
    const { id, name } = node.initiative;
    const key = `initiative:${id}`;
    const expanded = open(key);
    rows.push({ key, kind: 'initiative', id, depth: 0, label: name, expanded, counts: node.counts, initiativeId: id });
    if (!expanded) continue;
    for (const child of node.groups) group(child, 1, id);
    for (const f of node.features) {
      const fkey = `feature:${f.feature.id}`;
      const fexpanded = open(fkey);
      rows.push({
        key: fkey,
        kind: 'feature',
        id: f.feature.id,
        depth: 1,
        label: f.feature.name,
        expanded: fexpanded,
        counts: f.counts,
        featureStatus: f.status,
        initiativeId: id,
      });
      if (fexpanded) sessions(f.sessions, 2, id);
    }
    sessions(node.sessions, 1, id);
  }

  if (tree.unsorted.sessions.length) {
    const expanded = open(UNSORTED_KEY);
    rows.push({
      key: UNSORTED_KEY,
      kind: 'unsorted',
      id: '',
      depth: 0,
      label: 'Unsorted',
      expanded,
      counts: tree.unsorted.counts,
      initiativeId: null,
    });
    if (expanded) sessions(tree.unsorted.sessions, 1, null);
  }
  return rows;
}

/**
 * "Collapse others": opens `key` and the nodes above it, collapses every other node, and leaves
 * the nodes below `key` as they were. Pure.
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
