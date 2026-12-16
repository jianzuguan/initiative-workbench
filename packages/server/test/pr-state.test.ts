import { describe, expect, it } from 'vitest';
import { type GhPull, pickPull, prState } from '../src/github/pr-state.ts';

const pull = (over: Partial<GhPull> = {}): GhPull => ({
  number: 1,
  html_url: 'https://github.com/o/r/pull/1',
  state: 'open',
  draft: false,
  merged_at: null,
  requested_reviewers: [],
  requested_teams: [],
  ...over,
});
const review = (login: string, state: string) => ({ user: { login }, state });

describe('prState', () => {
  it('reads merged, closed and draft first', () => {
    expect(prState(pull({ state: 'closed', merged_at: 't' }), [])).toBe('merged');
    expect(prState(pull({ state: 'closed' }), [review('a', 'APPROVED')])).toBe('closed');
    expect(prState(pull({ draft: true }), [review('a', 'APPROVED')])).toBe('draft');
  });

  it('uses each reviewer’s latest verdict, and changes requested beats approvals', () => {
    expect(prState(pull(), [review('a', 'APPROVED')])).toBe('approved');
    expect(prState(pull(), [review('a', 'APPROVED'), review('b', 'CHANGES_REQUESTED')])).toBe('changes_requested');
    expect(prState(pull(), [review('a', 'CHANGES_REQUESTED'), review('a', 'APPROVED')])).toBe('approved');
    expect(prState(pull(), [review('a', 'APPROVED'), review('a', 'COMMENTED')])).toBe('approved');
    expect(prState(pull(), [{ user: null, state: 'APPROVED' }])).toBe('open');
  });

  it('is review_requested while reviewers or teams are asked and no verdict is in, else open', () => {
    expect(prState(pull({ requested_reviewers: [{}] }), [])).toBe('review_requested');
    expect(prState(pull({ requested_teams: [{}] }), [review('a', 'COMMENTED')])).toBe('review_requested');
    expect(prState(pull({ requested_reviewers: undefined, requested_teams: undefined }), [])).toBe('open');
    expect(prState(pull({ draft: undefined }), [])).toBe('open');
  });
});

describe('pickPull', () => {
  it('follows the open PR, else the newest', () => {
    expect(pickPull([pull({ number: 3, state: 'closed' }), pull({ number: 2 })])?.number).toBe(2);
    expect(pickPull([pull({ number: 2, state: 'closed' }), pull({ number: 5, state: 'closed' })])?.number).toBe(5);
    expect(pickPull([])).toBeUndefined();
  });
});
