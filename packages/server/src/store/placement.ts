import type { Initiative } from '@iw/shared';
import type { Db } from '../db/open.ts';
import { getDirection } from './directions.ts';
import { getFeature } from './features.ts';
import { getGroup } from './groups.ts';
import { getInitiative } from './initiatives.ts';
import type { Placement } from './sessions.ts';

export type Resolved = { ok: true; placement: Placement; initiative: Initiative | null } | { ok: false; error: string };

export type PlacementIds = {
  initiativeId?: string | null;
  directionId?: string | null;
  groupId?: string | null;
  featureId?: string | null;
};

/**
 * Checks a session placement and fills in the initiative (and a feature's direction).
 * Nothing given = Unsorted. Every id must exist and belong to the same initiative.
 * Groups sit directly under an initiative, so a group never goes with a direction.
 */
export function resolvePlacement(db: Db, ids: PlacementIds): Resolved {
  const group = ids.groupId ? getGroup(db, ids.groupId) : undefined;
  if (ids.groupId && !group) return { ok: false, error: 'Unknown group' };
  if (group?.archivedAt) return { ok: false, error: 'Group is archived' };
  const feature = ids.featureId ? getFeature(db, ids.featureId) : undefined;
  if (ids.featureId && !feature) return { ok: false, error: 'Unknown feature' };
  const directionId = ids.directionId ?? feature?.directionId ?? null;
  if (feature && ids.directionId && ids.directionId !== feature.directionId)
    return { ok: false, error: 'That feature belongs to another direction' };
  const direction = directionId ? getDirection(db, directionId) : undefined;
  if (directionId && !direction) return { ok: false, error: 'Unknown direction' };
  if (direction?.archivedAt) return { ok: false, error: 'Direction is archived' };
  if (direction && group) return { ok: false, error: 'Groups sit directly under an initiative, not a direction' };
  const owners = new Set(
    [ids.initiativeId, direction?.initiativeId, group?.initiativeId, feature?.initiativeId].filter((id) => id),
  );
  if (owners.size > 1) return { ok: false, error: 'Direction, group, feature and initiative must match' };
  const [initiativeId] = owners;
  if (!initiativeId)
    return {
      ok: true,
      placement: { initiativeId: null, directionId: null, groupId: null, featureId: null },
      initiative: null,
    };
  const initiative = getInitiative(db, initiativeId);
  if (!initiative) return { ok: false, error: 'Unknown initiative' };
  if (initiative.archivedAt) return { ok: false, error: 'Initiative is archived' };
  return {
    ok: true,
    placement: {
      initiativeId,
      directionId: direction?.id ?? null,
      groupId: group?.id ?? null,
      featureId: feature?.id ?? null,
    },
    initiative,
  };
}
