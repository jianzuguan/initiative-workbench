import type { SessionGit } from '@iw/shared';

/** What the row under the prompt box shows for the branch: undefined while loading, null outside git. Pure. */
export function branchLabel(git: SessionGit | undefined): string | null | undefined {
  if (!git) return undefined;
  if (git.branch) return git.branch;
  return git.detachedAt ? `detached at ${git.detachedAt}` : null;
}
