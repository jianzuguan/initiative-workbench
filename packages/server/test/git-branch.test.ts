import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { currentBranch } from '../src/git/branch.ts';
import { runGit } from '../src/git/worktrees.ts';

const dirs: string[] = [];
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), 'iw-branch-'));
  dirs.push(dir);
  return dir;
};
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd })
    .toString()
    .trim();

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('currentBranch', () => {
  it('names the checked-out branch, even before its first commit', async () => {
    const dir = tempDir();
    git(dir, 'init', '-q', '-b', 'start');
    expect(await currentBranch(runGit, dir)).toEqual({ branch: 'start', detachedAt: null });
    git(dir, 'commit', '-q', '--allow-empty', '-m', 'one');
    git(dir, 'switch', '-q', '-c', 'feature/two');
    expect(await currentBranch(runGit, dir)).toEqual({ branch: 'feature/two', detachedAt: null });
  });

  it('gives the short commit when HEAD is detached', async () => {
    const dir = tempDir();
    git(dir, 'init', '-q', '-b', 'main');
    git(dir, 'commit', '-q', '--allow-empty', '-m', 'one');
    git(dir, 'switch', '-q', '--detach');
    expect(await currentBranch(runGit, dir)).toEqual({
      branch: null,
      detachedAt: git(dir, 'rev-parse', '--short', 'HEAD'),
    });
  });

  it('is empty outside a repo or for a missing folder', async () => {
    const outside = { branch: null, detachedAt: null };
    expect(await currentBranch(runGit, tempDir())).toEqual(outside);
    expect(await currentBranch(runGit, join(tempDir(), 'gone'))).toEqual(outside);
  });

  it('treats empty git output as nothing', async () => {
    expect(await currentBranch(async () => '\n', '/x')).toEqual({ branch: null, detachedAt: null });
  });
});
