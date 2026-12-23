import type { MoveRequest } from '@iw/shared';
import { eq, isNotNull } from 'drizzle-orm';
import type { Db } from '../db/open.ts';
import { sessions } from '../db/schema.ts';
import { reorder } from '../organization/reorder.ts';
import { childNodes, getNode, isArchived, isWithin, updateNode } from './nodes.ts';
import { getWorkItem } from './work-items.ts';

export type MoveResult = { ok: true } | { ok: false; status: 400 | 404; error: string };

const bad = (error: string): MoveResult => ({ ok: false, status: 400, error });

/**
 * Applies a `POST /api/move`: re-parents the node if asked, then renumbers its new siblings. Everything below it goes
 * with it. One transaction; better-sqlite3 is synchronous, so the helpers can use `db` inside it.
 */
export function moveNode(db: Db, { id, parentId, index }: MoveRequest): MoveResult {
  return db.transaction(() => {
    const node = getNode(db, id);
    if (!node) return { ok: false, status: 404, error: 'Not found' };
    const target = parentId === undefined ? node.parentId : parentId;
    if (target && !getNode(db, target)) return bad('Unknown parent');
    if (isArchived(db, target)) return bad('That place is archived');
    if (isWithin(db, target, id)) return bad('Nothing can move inside itself');
    const siblings = childNodes(db, target);
    updateNode(db, id, { parentId: target });
    for (const change of reorder(siblings, id, index)) updateNode(db, change.id, { order: change.order });
    dropStrayWorkItems(db);
    return { ok: true };
  });
}

/**
 * A chat works on a git branch tracked on its node or one above it. A chat that moved away from that node lets go of
 * the branch.
 */
function dropStrayWorkItems(db: Db): void {
  for (const session of db.select().from(sessions).where(isNotNull(sessions.workItemId)).all()) {
    const nodeId = getWorkItem(db, session.workItemId as string)?.nodeId;
    if (nodeId && isWithin(db, session.id, nodeId)) continue;
    db.update(sessions).set({ workItemId: null }).where(eq(sessions.id, session.id)).run();
  }
}
