import type { Initiative } from '@iw/shared';
import type { Db } from '../db/open.ts';
import { getFeature } from './features.ts';
import { getGroup } from './groups.ts';
import { getInitiative } from './initiatives.ts';
import type { Placement } from './sessions.ts';

export type Resolved = { ok: true; placement: Placement; initiative: Initiative | null } | { ok: false; error: string };

/**
 * Checks a session placement and fills in the initiative from the group or feature.
 * Nothing given = Unsorted. Every id must exist and belong to the same initiative.
 */
export function resolvePlacement(
  db: Db,
  ids: { initiativeId?: string | null; groupId?: string | null; featureId?: string | null },
): Resolved {
  const group = ids.groupId ? getGroup(db, ids.groupId) : undefined;
  if (ids.groupId && !group) return { ok: false, error: 'Unknown group' };
  if (group?.archivedAt) return { ok: false, error: 'Group is archived' };
  const feature = ids.featureId ? getFeature(db, ids.featureId) : undefined;
  if (ids.featureId && !feature) return { ok: false, error: 'Unknown feature' };
  const owners = new Set([ids.initiativeId, group?.initiativeId, feature?.initiativeId].filter((id) => id));
  if (owners.size > 1) return { ok: false, error: 'Group, feature and initiative must match' };
  const [initiativeId] = owners;
  if (!initiativeId)
    return { ok: true, placement: { initiativeId: null, groupId: null, featureId: null }, initiative: null };
  const initiative = getInitiative(db, initiativeId);
  if (!initiative) return { ok: false, error: 'Unknown initiative' };
  if (initiative.archivedAt) return { ok: false, error: 'Initiative is archived' };
  return {
    ok: true,
    placement: { initiativeId, groupId: group?.id ?? null, featureId: feature?.id ?? null },
    initiative,
  };
}
