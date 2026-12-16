import type { PrState } from '@iw/shared';

/** One PR as `gh pr list --json` gives it (the fields in PR_FIELDS). */
export type GhPr = {
  number: number;
  url: string;
  state: 'OPEN' | 'CLOSED' | 'MERGED';
  isDraft: boolean;
  /** Only set when the base branch requires reviews. */
  reviewDecision: 'APPROVED' | 'CHANGES_REQUESTED' | 'REVIEW_REQUIRED' | '' | null;
  reviewRequests: unknown[];
  /** Each reviewer's latest review (a dismissed one shows as DISMISSED). */
  latestReviews: { state: string }[];
};

export const PR_FIELDS = 'number,url,state,isDraft,reviewDecision,reviewRequests,latestReviews';

/** The PR to follow for a branch: an open one if there is one, else the newest. */
export function pickPr(prs: GhPr[]): GhPr | undefined {
  return prs.find((p) => p.state === 'OPEN') ?? [...prs].sort((a, b) => b.number - a.number)[0];
}

/**
 * A PR's state for the feature roll-up (docs/PLAN.md §1.1). Pure.
 * GitHub's review decision wins when the branch requires reviews; otherwise each reviewer's latest
 * review counts, and an outstanding "changes requested" beats approvals.
 */
export function prState(pr: GhPr): PrState {
  if (pr.state === 'MERGED') return 'merged';
  if (pr.state === 'CLOSED') return 'closed';
  if (pr.isDraft) return 'draft';
  const verdicts = pr.latestReviews.map((r) => r.state);
  if (pr.reviewDecision === 'CHANGES_REQUESTED' || verdicts.includes('CHANGES_REQUESTED')) return 'changes_requested';
  if (pr.reviewDecision === 'REVIEW_REQUIRED') return 'review_requested';
  if (pr.reviewDecision === 'APPROVED' || verdicts.includes('APPROVED')) return 'approved';
  if (pr.reviewRequests.length > 0) return 'review_requested';
  return 'open';
}
