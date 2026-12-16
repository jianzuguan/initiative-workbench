import type { PrState } from '@iw/shared';

/** The fields we read from GitHub's REST "list pull requests" response. */
export type GhPull = {
  number: number;
  html_url: string;
  state: 'open' | 'closed';
  draft?: boolean;
  merged_at: string | null;
  requested_reviewers?: unknown[];
  requested_teams?: unknown[];
};

/** The fields we read from GitHub's REST "list reviews" response, oldest first. */
export type GhReview = { user: { login: string } | null; state: string };

/** The PR to follow for a branch: an open one if there is one, else the newest. */
export function pickPull(pulls: GhPull[]): GhPull | undefined {
  return pulls.find((p) => p.state === 'open') ?? [...pulls].sort((a, b) => b.number - a.number)[0];
}

/**
 * A PR's state for the feature roll-up (docs/PLAN.md §1.1). Pure.
 * Each reviewer's latest approving or blocking review counts; comments don't. Any outstanding
 * "changes requested" wins over approvals, as on GitHub.
 */
export function prState(pull: GhPull, reviews: GhReview[]): PrState {
  if (pull.merged_at) return 'merged';
  if (pull.state === 'closed') return 'closed';
  if (pull.draft) return 'draft';
  const latest = new Map<string, string>();
  for (const review of reviews) {
    if (review.user && (review.state === 'APPROVED' || review.state === 'CHANGES_REQUESTED')) {
      latest.set(review.user.login, review.state);
    }
  }
  const verdicts = [...latest.values()];
  if (verdicts.includes('CHANGES_REQUESTED')) return 'changes_requested';
  if (verdicts.includes('APPROVED')) return 'approved';
  if ((pull.requested_reviewers?.length ?? 0) + (pull.requested_teams?.length ?? 0) > 0) return 'review_requested';
  return 'open';
}
