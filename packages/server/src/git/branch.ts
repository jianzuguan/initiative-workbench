import type { SessionGit } from '@iw/shared';
import type { RunGit } from './worktrees.ts';

/**
 * The branch checked out in `cwd`, read fresh each time because a session can switch branches.
 * `symbolic-ref` also names a branch with no commits yet; when it fails, HEAD is detached (or the
 * folder is not in a repo, or is gone, and then both are null).
 */
export async function currentBranch(git: RunGit, cwd: string): Promise<SessionGit> {
  const branch = await git(['symbolic-ref', '--short', '-q', 'HEAD'], cwd).then(
    (out) => out.trim() || null,
    () => null,
  );
  if (branch) return { branch, detachedAt: null };
  const commit = await git(['rev-parse', '--short', 'HEAD'], cwd).then(
    (out) => out.trim() || null,
    () => null,
  );
  return { branch: null, detachedAt: commit };
}
