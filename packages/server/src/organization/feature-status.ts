import type { FeatureStatus, PrState, SessionStatus } from '@iw/shared';

export type FeatureStatusInput = {
  override: FeatureStatus | null;
  sessionStatuses: SessionStatus[];
  prStates: (PrState | null)[];
};

/**
 * A feature's status (docs/PLAN.md §1.1): the override if set, otherwise the most urgent of
 * needs_input > working > pr_ready > in_review > merged > planned.
 * Draft PRs count as not yet in review; closed (unmerged) PRs are ignored when deciding "all merged".
 */
export function featureStatus({ override, sessionStatuses, prStates }: FeatureStatusInput): FeatureStatus {
  if (override) return override;
  if (sessionStatuses.includes('needs_input')) return 'needs_input';
  if (sessionStatuses.includes('working')) return 'working';
  if (prStates.some((s) => s === 'review_requested' || s === 'approved')) return 'pr_ready';
  if (prStates.some((s) => s === 'open' || s === 'changes_requested')) return 'in_review';
  const live = prStates.filter((s) => s !== 'closed');
  if (live.length > 0 && live.every((s) => s === 'merged')) return 'merged';
  return 'planned';
}
