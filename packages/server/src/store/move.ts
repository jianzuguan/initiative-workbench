import type { MoveRequest } from '@iw/shared';
import { eq, isNotNull } from 'drizzle-orm';
import type { Db } from '../db/open.ts';
import { nodes, sessions } from '../db/schema.ts';
import { type Ordered, reorder } from '../organization/reorder.ts';
import { ancestry, childNodes, findParent, getNode, isWithin } from './nodes.ts';
import { getSession, siblingSessions } from './sessions.ts';
import { getWorkItem } from './work-items.ts';

export type MoveResult = { ok: true } | { ok: false; status: 400 | 404; error: string };

const notFound: MoveResult = { ok: false, status: 404, error: 'Not found' };
const bad = (error: string): MoveResult => ({ ok: false, status: 400, error });

/**
 * Applies a `POST /api/move`: re-parents the node or session if asked, then renumbers its new siblings of the same
 * kind. Everything below it goes with it. One transaction; better-sqlite3 is synchronous, so the helpers can use `db`
 * inside it.
 */
export function moveNode(db: Db, move: MoveRequest): MoveResult {
  return db.transaction(() => (move.kind === 'node' ? moveTreeNode(db, move) : moveSession(db, move)));
}

/** Checks a new parent: it exists, is live, and isn't the thing being moved or below it. */
function checkParent(db: Db, id: string, parentId: string | null): MoveResult | undefined {
  if (parentId === null) return undefined;
  const parent = findParent(db, parentId);
  if (!parent) return bad('Unknown parent');
  if ((parent.kind === 'node' ? parent.node : parent.session).archivedAt) return bad('That place is archived');
  if (isWithin(db, parentId, id)) return bad('Nothing can move inside itself');
  return undefined;
}

function moveTreeNode(db: Db, { id, parentId, index }: MoveRequest): MoveResult {
  const node = getNode(db, id);
  if (!node) return notFound;
  const target = parentId === undefined ? node.parentId : parentId;
  const problem = checkParent(db, id, target);
  if (problem) return problem;
  const siblings = childNodes(db, target);
  db.update(nodes).set({ parentId: target }).where(eq(nodes.id, id)).run();
  apply(reorder(siblings, id, index), (o) => db.update(nodes).set({ order: o.order }).where(eq(nodes.id, o.id)));
  dropStrayWorkItems(db);
  return { ok: true };
}

function moveSession(db: Db, { id, parentId, index }: MoveRequest): MoveResult {
  const session = getSession(db, id);
  if (!session) return notFound;
  const fork = session.kind === 'branch' || session.kind === 'temp';
  const target = parentId === undefined ? session.parentId : parentId;
  if (fork && target !== session.parentId) return bad('A fork stays under the session it came from');
  const problem = checkParent(db, id, target);
  if (problem) return problem;
  const siblings = siblingSessions(db, target);
  db.update(sessions).set({ parentId: target }).where(eq(sessions.id, id)).run();
  // A node's own terminal, left in Unsorted by an archived place, becomes a terminal of its own once it is moved.
  db.update(nodes).set({ terminalId: null }).where(eq(nodes.terminalId, id)).run();
  apply(reorder(siblings, id, index), (o) => db.update(sessions).set({ order: o.order }).where(eq(sessions.id, o.id)));
  dropStrayWorkItems(db);
  return { ok: true };
}

/**
 * A session works on a git branch tracked on a node above it. A session that moved away from that node lets go of
 * the branch.
 */
function dropStrayWorkItems(db: Db): void {
  const onBranch = db.select().from(sessions).where(isNotNull(sessions.workItemId)).all();
  for (const session of onBranch) {
    const nodeId = getWorkItem(db, session.workItemId as string)?.nodeId;
    const above = ancestry(db, session.parentId).some((p) => p.kind === 'node' && p.node.id === nodeId);
    if (!above) db.update(sessions).set({ workItemId: null }).where(eq(sessions.id, session.id)).run();
  }
}

function apply(changes: Ordered[], update: (change: Ordered) => { run(): unknown }): void {
  for (const change of changes) update(change).run();
}
