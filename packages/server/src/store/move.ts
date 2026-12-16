import type { MoveRequest } from '@iw/shared';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { Db } from '../db/open.ts';
import { directions, features, groups, initiatives, sessions } from '../db/schema.ts';
import { type Ordered, reorder } from '../organization/reorder.ts';
import { getDirection, initiativeDirections } from './directions.ts';
import { featuresIn, getFeature } from './features.ts';
import { getGroup } from './groups.ts';
import { getInitiative } from './initiatives.ts';
import { resolvePlacement } from './placement.ts';
import { getSession, sessionSubtree, siblingSessions } from './sessions.ts';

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
      case 'direction':
        return moveDirection(db, move);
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

function moveDirection(db: Db, { id, parentId, index }: MoveRequest): MoveResult {
  const direction = getDirection(db, id);
  if (!direction) return notFound;
  if (parentId != null && parentId !== direction.initiativeId) return bad('Directions stay in their initiative');
  apply(reorder(initiativeDirections(db, direction.initiativeId), id, index), (o) =>
    db.update(directions).set({ order: o.order }).where(eq(directions.id, o.id)),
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
      if (!parent || parent.initiativeId !== group.initiativeId || parent.archivedAt)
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
  let directionId = feature.directionId;
  if (parentId != null) {
    directionId = parentId === feature.initiativeId ? null : parentId;
    if (directionId) {
      const direction = getDirection(db, directionId);
      if (!direction || direction.initiativeId !== feature.initiativeId || direction.archivedAt)
        return bad('Features stay in their initiative, directly or in one of its directions');
    }
  }
  const siblings = featuresIn(db, feature.initiativeId, directionId);
  if (directionId !== feature.directionId) {
    db.update(features).set({ directionId }).where(eq(features.id, id)).run();
    // Its sessions follow it.
    db.update(sessions).set({ directionId }).where(eq(sessions.featureId, id)).run();
  }
  apply(reorder(siblings, id, index), (o) => db.update(features).set({ order: o.order }).where(eq(features.id, o.id)));
  return { ok: true };
}

function moveSession(db: Db, { id, parentId, index }: MoveRequest): MoveResult {
  const session = getSession(db, id);
  if (!session) return notFound;
  if (session.parentSessionId) return bad('A branch stays under the session it came from');
  let placement = {
    initiativeId: session.initiativeId,
    directionId: session.directionId,
    groupId: session.groupId,
    featureId: session.featureId,
  };
  if (parentId !== undefined) {
    const resolved = resolvePlacement(db, parentIds(db, parentId));
    if (!resolved.ok) return bad(resolved.error);
    placement = resolved.placement;
  }
  const siblings = siblingSessions(db, placement);
  // A work item belongs to one feature: leaving the feature drops it.
  const workItem = placement.featureId === session.featureId ? {} : { workItemId: null };
  // Its branches go with it.
  db.update(sessions)
    .set({ ...placement, ...workItem })
    .where(
      inArray(
        sessions.id,
        sessionSubtree(db, id).map((s) => s.id),
      ),
    )
    .run();
  apply(reorder(siblings, id, index), (o) => db.update(sessions).set({ order: o.order }).where(eq(sessions.id, o.id)));
  return { ok: true };
}

/** Turns a session's new parent id (initiative, direction, group or feature, or null) into placement ids. */
function parentIds(db: Db, parentId: string | null) {
  if (parentId === null) return {};
  if (getDirection(db, parentId)) return { directionId: parentId };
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
