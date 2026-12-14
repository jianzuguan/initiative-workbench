import type { MoveRequest } from '@iw/shared';
import { and, eq, isNull } from 'drizzle-orm';
import type { Db } from '../db/open.ts';
import { features, groups, initiatives, sessions } from '../db/schema.ts';
import { type Ordered, reorder } from '../organization/reorder.ts';
import { getFeature } from './features.ts';
import { getGroup } from './groups.ts';
import { getInitiative } from './initiatives.ts';
import { resolvePlacement } from './placement.ts';
import { getSession } from './sessions.ts';

export type MoveResult = { ok: true } | { ok: false; status: 400 | 404; error: string };

const notFound: MoveResult = { ok: false, status: 404, error: 'Not found' };
const bad = (error: string): MoveResult => ({ ok: false, status: 400, error });

/**
 * Applies a `POST /api/move`: re-parents the node if asked, then renumbers its new siblings.
 * One transaction; better-sqlite3 is synchronous, so the helpers can use `db` inside it.
 */
export function moveNode(db: Db, move: MoveRequest): MoveResult {
  return db.transaction(() => {
    switch (move.kind) {
      case 'initiative':
        return moveInitiative(db, move);
      case 'group':
        return moveGroup(db, move);
      case 'feature':
        return moveFeature(db, move);
      case 'session':
        return moveSession(db, move);
    }
  });
}

function moveInitiative(db: Db, { id, index }: MoveRequest): MoveResult {
  if (!getInitiative(db, id)) return notFound;
  const siblings = db.select({ id: initiatives.id, order: initiatives.order }).from(initiatives);
  const live = siblings.where(isNull(initiatives.archivedAt)).all();
  apply(reorder(live, id, index), (o) =>
    db.update(initiatives).set({ order: o.order }).where(eq(initiatives.id, o.id)),
  );
  return { ok: true };
}

function moveGroup(db: Db, { id, parentId, index }: MoveRequest): MoveResult {
  const group = getGroup(db, id);
  if (!group) return notFound;
  let parentGroupId = group.parentGroupId;
  if (parentId !== undefined) {
    parentGroupId = parentId === group.initiativeId || parentId === null ? null : parentId;
    if (parentGroupId) {
      const parent = getGroup(db, parentGroupId);
      if (!parent || parent.initiativeId !== group.initiativeId)
        return bad('Parent must be a group in the same initiative');
      if (isDescendantOrSelf(db, parentGroupId, id)) return bad('A group cannot move inside itself');
    }
  }
  const siblings = db
    .select({ id: groups.id, order: groups.order })
    .from(groups)
    .where(
      and(
        eq(groups.initiativeId, group.initiativeId),
        parentGroupId ? eq(groups.parentGroupId, parentGroupId) : isNull(groups.parentGroupId),
        isNull(groups.archivedAt),
      ),
    )
    .all();
  db.update(groups).set({ parentGroupId }).where(eq(groups.id, id)).run();
  apply(reorder(siblings, id, index), (o) => db.update(groups).set({ order: o.order }).where(eq(groups.id, o.id)));
  return { ok: true };
}

function moveFeature(db: Db, { id, parentId, index }: MoveRequest): MoveResult {
  const feature = getFeature(db, id);
  if (!feature) return notFound;
  if (parentId != null && parentId !== feature.initiativeId) return bad('Features stay in their initiative');
  const siblings = db
    .select({ id: features.id, order: features.order })
    .from(features)
    .where(eq(features.initiativeId, feature.initiativeId))
    .all();
  apply(reorder(siblings, id, index), (o) => db.update(features).set({ order: o.order }).where(eq(features.id, o.id)));
  return { ok: true };
}

function moveSession(db: Db, { id, parentId, index }: MoveRequest): MoveResult {
  const session = getSession(db, id);
  if (!session) return notFound;
  let placement = { initiativeId: session.initiativeId, groupId: session.groupId, featureId: session.featureId };
  if (parentId !== undefined) {
    const resolved = resolvePlacement(db, parentIds(db, parentId));
    if (!resolved.ok) return bad(resolved.error);
    placement = resolved.placement;
  }
  // Same rule as the tree: a session sits under its feature, else its group, else its initiative.
  const where = placement.featureId
    ? eq(sessions.featureId, placement.featureId)
    : placement.groupId
      ? and(eq(sessions.groupId, placement.groupId), isNull(sessions.featureId))
      : and(
          placement.initiativeId ? eq(sessions.initiativeId, placement.initiativeId) : isNull(sessions.initiativeId),
          isNull(sessions.groupId),
          isNull(sessions.featureId),
        );
  const siblings = db.select({ id: sessions.id, order: sessions.order }).from(sessions).where(where).all();
  db.update(sessions).set(placement).where(eq(sessions.id, id)).run();
  apply(reorder(siblings, id, index), (o) => db.update(sessions).set({ order: o.order }).where(eq(sessions.id, o.id)));
  return { ok: true };
}

/** Turns a session's new parent id (initiative, group or feature, or null) into placement ids. */
function parentIds(db: Db, parentId: string | null) {
  if (parentId === null) return {};
  if (getGroup(db, parentId)) return { groupId: parentId };
  if (getFeature(db, parentId)) return { featureId: parentId };
  return { initiativeId: parentId };
}

function isDescendantOrSelf(db: Db, candidate: string, ancestor: string): boolean {
  for (let id: string | null = candidate; id; id = getGroup(db, id)?.parentGroupId ?? null) {
    if (id === ancestor) return true;
  }
  return false;
}

function apply(changes: Ordered[], update: (change: Ordered) => { run(): unknown }): void {
  for (const change of changes) update(change).run();
}
