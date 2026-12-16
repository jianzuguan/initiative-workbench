import { describe, expect, it } from 'vitest';
import { type GhPr, pickPr, prState } from '../src/github/pr-state.ts';

const pr = (over: Partial<GhPr> = {}): GhPr => ({
  number: 1,
  url: 'https://github.com/o/r/pull/1',
  state: 'OPEN',
  isDraft: false,
  reviewDecision: '',
  reviewRequests: [],
  latestReviews: [],
  ...over,
});
const reviews = (...states: string[]) => states.map((state) => ({ state }));

describe('prState', () => {
  it('reads merged, closed and draft first', () => {
    expect(prState(pr({ state: 'MERGED', latestReviews: reviews('CHANGES_REQUESTED') }))).toBe('merged');
    expect(prState(pr({ state: 'CLOSED', reviewDecision: 'APPROVED' }))).toBe('closed');
    expect(prState(pr({ isDraft: true, reviewDecision: 'APPROVED' }))).toBe('draft');
  });

  it('uses GitHub’s review decision when the branch requires reviews', () => {
    expect(prState(pr({ reviewDecision: 'APPROVED' }))).toBe('approved');
    expect(prState(pr({ reviewDecision: 'CHANGES_REQUESTED' }))).toBe('changes_requested');
    expect(prState(pr({ reviewDecision: 'REVIEW_REQUIRED', latestReviews: reviews('APPROVED') }))).toBe(
      'review_requested',
    );
    expect(prState(pr({ reviewDecision: 'REVIEW_REQUIRED', latestReviews: reviews('CHANGES_REQUESTED') }))).toBe(
      'changes_requested',
    );
  });

  it('otherwise uses each reviewer’s latest review; changes requested beats approvals; dismissed and comments don’t count', () => {
    expect(prState(pr({ latestReviews: reviews('APPROVED') }))).toBe('approved');
    expect(prState(pr({ latestReviews: reviews('APPROVED', 'CHANGES_REQUESTED') }))).toBe('changes_requested');
    expect(prState(pr({ reviewDecision: null, latestReviews: reviews('DISMISSED', 'COMMENTED') }))).toBe('open');
  });

  it('is review_requested while someone is asked and no verdict is in, else open', () => {
    expect(prState(pr({ reviewRequests: [{}] }))).toBe('review_requested');
    expect(prState(pr({ reviewRequests: [{}], latestReviews: reviews('APPROVED') }))).toBe('approved');
    expect(prState(pr())).toBe('open');
  });
});

describe('pickPr', () => {
  it('follows the open PR, else the newest', () => {
    expect(pickPr([pr({ number: 3, state: 'CLOSED' }), pr({ number: 2 })])?.number).toBe(2);
    expect(pickPr([pr({ number: 2, state: 'MERGED' }), pr({ number: 5, state: 'CLOSED' })])?.number).toBe(5);
    expect(pickPr([])).toBeUndefined();
  });
});
