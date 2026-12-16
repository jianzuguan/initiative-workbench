import type {
  DirectionState,
  FeatureStatus,
  MoveRequest,
  Session,
  StatusCounts,
  Tree,
  TreeFeature,
  TreeGroup,
  WorkItem,
} from '@iw/shared';

export type NodeKind = 'initiative' | 'direction' | 'group' | 'feature' | 'workItem' | 'session' | 'unsorted';

/** One visible line of the initiative tree. */
export type Row = {
  /** Unique across the tree: `<kind>:<id>`. Also the key for remembering what is collapsed. */
  key: string;
  kind: NodeKind;
  id: string;
  depth: number;
  label: string;
  /** Undefined for leaves (sessions without branches, work items); otherwise whether the children are shown. */
  expanded?: boolean;
  counts?: StatusCounts;
  status?: Session['status'];
  featureStatus?: FeatureStatus;
  /** For a direction row: exploring, chosen or dropped. */
  directionState?: DirectionState;
  /** For a work item row: its PR, if GitHub has one for the branch. */
  pr?: Pick<WorkItem, 'prNumber' | 'prUrl' | 'prState'>;
  /** For a work item row: its open worktree, if it has one. */
  worktreeId?: string | null;
  /** The initiative this row belongs to (null for Unsorted), for creating things under it. */
  initiativeId: string | null;
  /** The key of the row this one sits under; null at the top level. */
  parentKey: string | null;
  /** A session shown in Unsorted only because its initiative, direction or group was archived. */
  orphaned?: boolean;
  /** A session forked from the session it sits under: kept (`branch`) or a throwaway (`temp`). */
  branch?: 'branch' | 'temp';
  /** A shell rather than a Claude session. */
  terminal?: boolean;
  /** Started by "research this" on an inbox item. */
  research?: boolean;
};

export const UNSORTED_KEY = 'unsorted:';

/**
 * Flattens the tree into the rows to draw, skipping the children of collapsed nodes. Pure.
 * Under an initiative: directions, then groups, then features, then its own sessions. Under a direction: its
 * features, then its sessions. Under a feature: its branches (work items), then its sessions. Unsorted comes last,
 * and only when it holds sessions.
 */
export function toRows(tree: Tree, collapsed: ReadonlySet<string>): Row[] {
  const rows: Row[] = [];
  const open = (key: string) => !collapsed.has(key);
  // Branches share their parent's place in the tree, and are drawn under the parent instead.
  const sessions = (list: Session[], depth: number, initiativeId: string | null, parentKey: string) => {
    const ids = new Set(list.map((s) => s.id));
    const childrenOf = (id: string) => list.filter((s) => s.parentSessionId === id);
    const add = (s: Session, depth: number, parentKey: string) => {
      const key = `session:${s.id}`;
      const children = childrenOf(s.id);
      const row: Row = {
        key,
        kind: 'session',
        id: s.id,
        depth,
        label: s.title,
        status: s.status,
        initiativeId,
        parentKey,
      };
      if (children.length) row.expanded = open(key);
      if (s.kind === 'branch' || s.kind === 'temp') row.branch = s.kind;
      if (s.kind === 'terminal') row.terminal = true;
      if (s.kind === 'research') row.research = true;
      if (parentKey === UNSORTED_KEY && (s.initiativeId || s.directionId || s.groupId || s.featureId))
        row.orphaned = true;
      rows.push(row);
      if (row.expanded) for (const child of children) add(child, depth + 1, key);
    };
    for (const s of list) {
      if (!s.parentSessionId || !ids.has(s.parentSessionId)) add(s, depth, parentKey);
    }
  };
  const group = (node: TreeGroup, depth: number, initiativeId: string, parentKey: string) => {
    const key = `group:${node.group.id}`;
    const expanded = open(key);
    const { id, name } = node.group;
    rows.push({ key, kind: 'group', id, depth, label: name, expanded, counts: node.counts, initiativeId, parentKey });
    if (!expanded) return;
    for (const child of node.groups) group(child, depth + 1, initiativeId, key);
    sessions(node.sessions, depth + 1, initiativeId, key);
  };

  const feature = (f: TreeFeature, depth: number, initiativeId: string, parentKey: string) => {
    const key = `feature:${f.feature.id}`;
    const expanded = open(key);
    rows.push({
      key,
      kind: 'feature',
      id: f.feature.id,
      depth,
      label: f.feature.name,
      expanded,
      counts: f.counts,
      featureStatus: f.status,
      initiativeId,
      parentKey,
    });
    if (!expanded) return;
    for (const w of f.workItems) {
      const pr = { prNumber: w.prNumber, prUrl: w.prUrl, prState: w.prState };
      rows.push({
        key: `workItem:${w.id}`,
        kind: 'workItem',
        id: w.id,
        depth: depth + 1,
        label: w.branch,
        pr,
        worktreeId: w.worktreeId,
        initiativeId,
        parentKey: key,
      });
    }
    sessions(f.sessions, depth + 1, initiativeId, key);
  };

  for (const node of tree.initiatives) {
    const { id, name } = node.initiative;
    const key = `initiative:${id}`;
    const expanded = open(key);
    const counts = node.counts;
    rows.push({
      key,
      kind: 'initiative',
      id,
      depth: 0,
      label: name,
      expanded,
      counts,
      initiativeId: id,
      parentKey: null,
    });
    if (!expanded) continue;
    for (const d of node.directions) {
      const dkey = `direction:${d.direction.id}`;
      const dexpanded = open(dkey);
      rows.push({
        key: dkey,
        kind: 'direction',
        id: d.direction.id,
        depth: 1,
        label: d.direction.name,
        expanded: dexpanded,
        counts: d.counts,
        directionState: d.direction.state,
        initiativeId: id,
        parentKey: key,
      });
      if (!dexpanded) continue;
      for (const f of d.features) feature(f, 2, id, dkey);
      sessions(d.sessions, 2, id, dkey);
    }
    for (const child of node.groups) group(child, 1, id, key);
    for (const f of node.features) feature(f, 1, id, key);
    sessions(node.sessions, 1, id, key);
  }

  if (tree.unsorted.sessions.length) {
    const expanded = open(UNSORTED_KEY);
    const counts = tree.unsorted.counts;
    const label = 'Unsorted';
    rows.push({
      key: UNSORTED_KEY,
      kind: 'unsorted',
      id: '',
      depth: 0,
      label,
      expanded,
      counts,
      initiativeId: null,
      parentKey: null,
    });
    if (expanded) sessions(tree.unsorted.sessions, 1, null, UNSORTED_KEY);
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

export type DropPosition = 'before' | 'after' | 'inside';

/**
 * What dropping `draggedKey` on `targetKey` means, as a `POST /api/move`, or undefined when the drop isn't allowed.
 * `before`/`after` put it next to a node of the same kind under the same parent; `inside` puts it last under the target.
 * Follows the server's rules: initiatives and directions only reorder; features stay in their initiative, directly
 * or in one of its directions; groups sit under their initiative or a group in it, never inside themselves;
 * sessions go under an initiative, direction, group, feature or Unsorted. Pure.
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
  // Work items and branches stay where they are: a branch follows the session it came from.
  if (dragged.kind === 'unsorted' || dragged.kind === 'workItem' || dragged.branch) return undefined;
  const kind = dragged.kind;
  // The server counts only sessions really placed in Unsorted, not ones that landed there when their place was archived.
  const under = (parentKey: string | null) =>
    rows.filter((r) => r.parentKey === parentKey && r.kind === kind && r.key !== dragged.key && !r.orphaned);
  const within = (row: Row | undefined, key: string): boolean =>
    !!row && (row.key === key || within(row.parentKey ? byKey.get(row.parentKey) : undefined, key));
  const parentId = (parent: Row | undefined) => (!parent || parent.kind === 'unsorted' ? null : parent.id);

  if (position === 'inside') {
    const sameInitiative = target.initiativeId === dragged.initiativeId;
    const allowed =
      kind === 'session'
        ? target.kind !== 'session' && target.kind !== 'workItem'
        : kind === 'group'
          ? (target.kind === 'initiative' || target.kind === 'group') && sameInitiative && !within(target, dragged.key)
          : kind === 'feature' && (target.kind === 'initiative' || target.kind === 'direction') && sameInitiative;
    if (!allowed) return undefined;
    return { kind, id: dragged.id, parentId: parentId(target), index: under(target.key).length };
  }

  if (target.kind !== kind || target.orphaned || target.branch) return undefined;
  if (kind !== 'initiative' && kind !== 'session' && target.initiativeId !== dragged.initiativeId) return undefined;
  if (kind === 'group' && within(target, dragged.key)) return undefined;
  const index = under(target.parentKey).findIndex((r) => r.key === target.key) + (position === 'after' ? 1 : 0);
  const move: MoveRequest = { kind, id: dragged.id, index };
  if (kind === 'group' || kind === 'feature' || kind === 'session') {
    move.parentId = parentId(target.parentKey ? byKey.get(target.parentKey) : undefined);
  }
  return move;
}
