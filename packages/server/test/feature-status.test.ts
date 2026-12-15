import type { FeatureStatus, PrState, SessionStatus } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { featureStatus } from '../src/organization/feature-status.ts';

const status = (
  sessionStatuses: SessionStatus[],
  prStates: (PrState | null)[] = [],
  override: FeatureStatus | null = null,
) => featureStatus({ override, sessionStatuses, prStates });

describe('featureStatus', () => {
  it('is planned with no sessions and no work items', () => {
    expect(status([])).toBe('planned');
  });

  it('uses the override above everything else', () => {
    expect(status(['needs_input', 'working'], ['approved'], 'planned')).toBe('planned');
    expect(status([], [], 'merged')).toBe('merged');
  });

  it('puts needs_input above working above any PR state', () => {
    expect(status(['working', 'needs_input', 'idle'], ['approved'])).toBe('needs_input');
    expect(status(['ready_for_review', 'working'], ['review_requested'])).toBe('working');
  });

  it('is pr_ready when any PR has review requested or is approved', () => {
    expect(status(['idle'], ['open', 'review_requested'])).toBe('pr_ready');
    expect(status([], ['merged', 'approved'])).toBe('pr_ready');
  });

  it('is in_review when any PR is open or has changes requested', () => {
    expect(status(['ready_for_review'], ['open', 'merged'])).toBe('in_review');
    expect(status([], ['changes_requested'])).toBe('in_review');
  });

  it('is merged only when every live PR is merged', () => {
    expect(status(['done'], ['merged', 'merged'])).toBe('merged');
    expect(status([], ['merged', 'closed'])).toBe('merged');
    expect(status([], ['merged', null])).toBe('planned');
    expect(status([], ['merged', 'draft'])).toBe('planned');
  });

  it('treats draft, closed and missing PRs as planned', () => {
    expect(status([], ['draft'])).toBe('planned');
    expect(status([], ['closed'])).toBe('planned');
    expect(status([], [null, null])).toBe('planned');
  });

  it('ignores finished, failed and stopped sessions', () => {
    expect(status(['done', 'failed', 'stopped', 'idle', 'ready_for_review'])).toBe('planned');
  });
});
