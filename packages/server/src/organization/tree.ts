import type {
  Direction,
  Feature,
  Group,
  Initiative,
  Session,
  Tree,
  TreeFeature,
  TreeGroup,
  WorkItem,
} from '@iw/shared';
import { featureStatus } from './feature-status.ts';
import { rollup } from './rollup.ts';

export type TreeInput = {
  initiatives: Initiative[];
  directions: Direction[];
  groups: Group[];
  features: Feature[];
  workItems: WorkItem[];
  sessions: Session[];
};

const byOrder = <T extends { order: number }>(a: T, b: T) => a.order - b.order;

/**
 * Builds the nested tree with roll-up counts. Pure: callers pass every row.
 * Archived initiatives, directions and groups are left out, with everything under them except sessions.
 * A feature sits under its direction if it has one, else its initiative.
 * A session sits under its feature if it has one, else its group, else its direction, else its initiative;
 * no initiative = Unsorted.
 * A session whose place was archived also goes to Unsorted, so no session is ever unreachable.
 * Archived sessions are left out. Branches share their parent's place; the UI nests them under it.
 */
export function buildTree(input: TreeInput): Tree {
  const sessions = input.sessions.filter((s) => !s.archivedAt).sort(byOrder);
  const live = <T extends { archivedAt: string | null; order: number }>(rows: T[]) =>
    rows.filter((r) => !r.archivedAt).sort(byOrder);
  const groups = live(input.groups);

  const groupNode = (group: Group): TreeGroup => {
    const children = groups.filter((g) => g.parentGroupId === group.id).map(groupNode);
    const own = sessions.filter((s) => s.groupId === group.id && !s.featureId);
    return {
      group,
      counts: rollup(
        statuses(own),
        children.map((c) => c.counts),
      ),
      groups: children,
      sessions: own,
    };
  };

  const directions = live(input.directions);

  const featureNode = (feature: Feature): TreeFeature => {
    const own = sessions.filter((s) => s.featureId === feature.id);
    const workItems = input.workItems.filter((w) => w.featureId === feature.id).sort(byOrder);
    const status = featureStatus({
      override: feature.statusOverride,
      sessionStatuses: statuses(own),
      prStates: workItems.map((w) => w.prState),
    });
    return { feature, status, counts: rollup(statuses(own)), workItems, sessions: own };
  };
  const featuresIn = (initiativeId: string, directionId: string | null) =>
    input.features
      .filter((f) => f.initiativeId === initiativeId && f.directionId === directionId)
      .sort(byOrder)
      .map(featureNode);

  const initiatives = live(input.initiatives).map((initiative) => {
    const ownDirections = directions
      .filter((d) => d.initiativeId === initiative.id)
      .map((direction) => {
        const features = featuresIn(initiative.id, direction.id);
        const own = sessions.filter((s) => s.directionId === direction.id && !s.groupId && !s.featureId);
        return {
          direction,
          counts: rollup(
            statuses(own),
            features.map((f) => f.counts),
          ),
          features,
          sessions: own,
        };
      });
    const topGroups = groups.filter((g) => g.initiativeId === initiative.id && !g.parentGroupId).map(groupNode);
    const features = featuresIn(initiative.id, null);
    const own = sessions.filter(
      (s) => s.initiativeId === initiative.id && !s.directionId && !s.groupId && !s.featureId,
    );
    const childCounts = [...ownDirections, ...topGroups, ...features].map((c) => c.counts);
    return {
      initiative,
      counts: rollup(statuses(own), childCounts),
      directions: ownDirections,
      groups: topGroups,
      features,
      sessions: own,
    };
  });

  const shown = new Set<string>();
  const mark = (list: Session[]) => {
    for (const s of list) shown.add(s.id);
  };
  const markGroup = (node: TreeGroup): void => {
    mark(node.sessions);
    node.groups.forEach(markGroup);
  };
  for (const node of initiatives) {
    mark(node.sessions);
    node.groups.forEach(markGroup);
    for (const f of node.features) mark(f.sessions);
    for (const d of node.directions) {
      mark(d.sessions);
      for (const f of d.features) mark(f.sessions);
    }
  }
  const unsorted = sessions.filter((s) => !shown.has(s.id));
  return { initiatives, unsorted: { counts: rollup(statuses(unsorted)), sessions: unsorted } };
}

const statuses = (sessions: Session[]) => sessions.map((s) => s.status);
