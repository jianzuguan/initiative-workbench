import { execFile } from 'node:child_process';
import { basename, join } from 'node:path';

/** Runs git with arguments (never a shell) in a folder; rejects with git's own message. */
export type RunGit = (args: string[], cwd: string) => Promise<string>;

export const runGit: RunGit = (args, cwd) =>
  new Promise((resolve, reject) => {
    execFile('git', args, { cwd, timeout: 60_000, maxBuffer: 10 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) reject(new Error(stderr.trim() || error.message));
      else resolve(stdout);
    });
  });

/**
 * Where the app puts a worktree it creates: `<root>/<repo folder>-<repo id>/<branch>`. The repo id
 * keeps two repos with the same folder name apart; a branch with slashes nests. Pure.
 */
export function appWorktreePath(root: string, repo: { id: string; path: string }, branch: string): string {
  return join(root, `${basename(repo.path)}-${repo.id.slice(0, 8)}`, branch);
}

/** What would be lost by deleting a worktree's folder. */
export type WorktreeState = { exists: boolean; changedFiles: number; unpushedCommits: number };

/** Reasons a worktree's folder should not be deleted without forcing it; empty when it is safe. Pure. */
export function closeProblems(state: WorktreeState): string[] {
  const problems: string[] = [];
  if (state.changedFiles) {
    problems.push(`${state.changedFiles} uncommitted ${state.changedFiles === 1 ? 'change' : 'changes'}`);
  }
  if (state.unpushedCommits) {
    problems.push(
      `${state.unpushedCommits} ${state.unpushedCommits === 1 ? 'commit' : 'commits'} not pushed or merged`,
    );
  }
  return problems;
}

/**
 * Creates a worktree for `branch`: checks it out if it exists locally, tracks `origin/<branch>` if
 * only the remote has it (a pushed branch or an open PR), otherwise starts it from `base`.
 */
export async function addWorktree(
  git: RunGit,
  repoPath: string,
  options: { path: string; branch: string; base: string },
): Promise<void> {
  await git(['check-ref-format', '--branch', options.branch], repoPath).catch(() => {
    throw new Error(`"${options.branch}" is not a valid branch name`);
  });
  const has = (ref: string) =>
    git(['rev-parse', '--verify', '--quiet', ref], repoPath).then(
      () => true,
      () => false,
    );
  const args = (await has(`refs/heads/${options.branch}`))
    ? ['worktree', 'add', options.path, options.branch]
    : (await has(`refs/remotes/origin/${options.branch}`))
      ? ['worktree', 'add', '--track', '-b', options.branch, options.path, `origin/${options.branch}`]
      : ['worktree', 'add', '-b', options.branch, options.path, options.base];
  await git(args, repoPath);
}

/**
 * Uncommitted changes, and commits that are only on this branch: on no remote and not in the
 * default branch (so a fresh branch in a repo with no remote has none). A missing folder has
 * nothing to lose.
 */
export async function worktreeState(
  git: RunGit,
  path: string,
  exists: boolean,
  defaultBranch: string,
): Promise<WorktreeState> {
  if (!exists) return { exists, changedFiles: 0, unpushedCommits: 0 };
  const status = await git(['status', '--porcelain'], path);
  const unpushed = await git(
    ['rev-list', '--count', 'HEAD', '--not', '--remotes', `refs/heads/${defaultBranch}`],
    path,
  ).catch(() => git(['rev-list', '--count', 'HEAD', '--not', '--remotes'], path));
  return {
    exists,
    changedFiles: status.split('\n').filter((line) => line.trim()).length,
    unpushedCommits: Number(unpushed.trim()) || 0,
  };
}

/** Makes git forget worktrees whose folders were deleted by hand, so their paths can be used again. */
export async function pruneWorktrees(git: RunGit, repoPath: string): Promise<void> {
  await git(['worktree', 'prune'], repoPath);
}

/** Deletes the worktree's folder through git, so git forgets it too. The branch is kept. */
export async function removeWorktree(git: RunGit, repoPath: string, path: string, force: boolean): Promise<void> {
  await git(['worktree', 'remove', ...(force ? ['--force'] : []), path], repoPath);
}
