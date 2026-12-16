import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Session, Worktree, WorktreeClosePreview } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { openDb } from '../src/db/open.ts';
import { repos } from '../src/db/schema.ts';
import { appWorktreePath, closeProblems, runGit } from '../src/git/worktrees.ts';
import { workspaceRoutes } from '../src/http/workspaces.ts';
import { archiveSession } from '../src/store/branch.ts';
import { createFeature } from '../src/store/features.ts';
import { createInitiative } from '../src/store/initiatives.ts';
import { createRepo, createWorktree, getWorktree } from '../src/store/repos.ts';
import { linkWorktree } from '../src/store/session-worktrees.ts';
import { createSession, getSession } from '../src/store/sessions.ts';
import { createWorkItem, getWorkItem } from '../src/store/work-items.ts';

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], {
    cwd,
    encoding: 'utf8',
  });

/** A repo cloned from a local "origin", one pushed commit on main, a feature and a work item. */
function setup(onArchive?: (sessionId: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), 'iw-ws-'));
  const origin = join(dir, 'origin.git');
  const repoPath = join(dir, 'app');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin]);
  execFileSync('git', ['clone', '-q', origin, repoPath]);
  git(repoPath, 'checkout', '-q', '-b', 'main');
  writeFileSync(join(repoPath, 'README.md'), 'hello\n');
  git(repoPath, 'add', '.');
  git(repoPath, 'commit', '-q', '-m', 'first');
  git(repoPath, 'push', '-q', 'origin', 'main');

  const db = openDb(':memory:');
  createRepo(db, { id: 'repo-12345678-x', path: repoPath, remoteUrl: origin, defaultBranch: 'main', label: 'app' });
  createInitiative(db, { id: 'i', slug: 'i', name: 'I', description: '', cwd: dir, order: 0 });
  createFeature(db, { id: 'f', initiativeId: 'i', name: 'F', description: '', order: 0 });
  createWorkItem(db, { id: 'w', featureId: 'f', repoId: 'repo-12345678-x', branch: 'feat/dark-theme', order: 0 });
  const root = join(dir, 'worktrees');
  let treeChanges = 0;
  const archived: string[] = [];
  const app = workspaceRoutes({
    db,
    git: runGit,
    worktreesRoot: root,
    archive: async (id) => {
      archived.push(id);
      onArchive?.(id);
      return archiveSession(db, id, '2026-12-16T12:00:00.000Z');
    },
    onTreeChanged: () => {
      treeChanges += 1;
    },
    now: () => new Date('2026-12-16T12:00:00.000Z'),
  });
  const call = async <T>(method: string, path: string, body?: unknown): Promise<[number, T]> => {
    const response = await app.request(path, {
      method,
      headers: { 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    });
    return [response.status, (await response.json()) as T];
  };
  return { dir, db, repoPath, root, call, archived, treeChanges: () => treeChanges };
}

describe('closeProblems', () => {
  it('lists what would be lost, or nothing', () => {
    expect(closeProblems({ exists: true, changedFiles: 0, unpushedCommits: 0 })).toEqual([]);
    expect(closeProblems({ exists: true, changedFiles: 1, unpushedCommits: 1 })).toEqual([
      '1 uncommitted change',
      '1 commit not pushed or merged',
    ]);
    expect(closeProblems({ exists: true, changedFiles: 3, unpushedCommits: 2 })).toEqual([
      '3 uncommitted changes',
      '2 commits not pushed or merged',
    ]);
  });

  it('puts app worktrees under the repo folder and id, nesting branch folders', () => {
    expect(appWorktreePath('/w', { id: 'abcdef123456', path: '/code/app' }, 'feat/x')).toBe('/w/app-abcdef12/feat/x');
  });
});

describe('workspaces', () => {
  it("creates a work item's worktree on a new branch from the default branch", async () => {
    const s = setup();
    const [status, worktree] = await s.call<Worktree>('POST', '/work-items/w/worktree');
    expect(status).toBe(201);
    expect(worktree).toMatchObject({
      path: join(s.root, 'app-repo-123', 'feat/dark-theme'),
      branch: 'feat/dark-theme',
      createdByApp: true,
      removedAt: null,
    });
    expect(git(worktree.path, 'rev-parse', '--abbrev-ref', 'HEAD').trim()).toBe('feat/dark-theme');
    expect(existsSync(join(worktree.path, 'README.md'))).toBe(true);
    expect(getWorkItem(s.db, 'w')?.worktreeId).toBe(worktree.id);
    expect(s.treeChanges()).toBe(1);
    expect(await s.call('POST', '/work-items/w/worktree')).toEqual([
      409,
      { error: 'This branch already has a worktree' },
    ]);
    expect(await s.call('POST', '/work-items/nope/worktree')).toEqual([404, { error: 'Not found' }]);
  });

  it('checks out a branch that already exists, and explains a bad branch name', async () => {
    const s = setup();
    git(s.repoPath, 'branch', 'feat/dark-theme');
    git(s.repoPath, 'commit', '-q', '--allow-empty', '-m', 'on main only');
    const [, worktree] = await s.call<Worktree>('POST', '/work-items/w/worktree');
    expect(git(worktree.path, 'log', '-1', '--format=%s').trim()).toBe('first');

    createWorkItem(s.db, { id: 'bad', featureId: 'f', repoId: 'repo-12345678-x', branch: 'bad..name', order: 1 });
    expect(await s.call('POST', '/work-items/bad/worktree')).toEqual([
      400,
      { error: `Couldn't create the worktree: "bad..name" is not a valid branch name` },
    ]);
    expect(getWorkItem(s.db, 'bad')?.worktreeId).toBeNull();
  });

  it('previews and closes a clean worktree: archives its sessions, deletes the folder, keeps the branch', async () => {
    const s = setup();
    const [, worktree] = await s.call<Worktree>('POST', '/work-items/w/worktree');
    createSession(s.db, { id: 'in-folder', engine: 'fake', title: 'In folder', cwd: join(worktree.path, 'src') });
    createSession(s.db, { id: 'on-item', engine: 'fake', title: 'On item', cwd: s.dir, workItemId: 'w' });
    createSession(s.db, { id: 'linked', engine: 'fake', title: 'Linked', cwd: s.dir });
    linkWorktree(s.db, 'linked', worktree.id);
    createSession(s.db, { id: 'elsewhere', engine: 'fake', title: 'Elsewhere', cwd: `${worktree.path}-other` });
    createSession(s.db, { id: 'old', engine: 'fake', title: 'Old', cwd: worktree.path });
    archiveSession(s.db, 'old', '2026-12-01T00:00:00.000Z');

    const [, preview] = await s.call<WorktreeClosePreview>('GET', `/worktrees/${worktree.id}/close`);
    expect(preview.deletesFolder).toBe(true);
    expect(preview.problems).toEqual([]);
    expect(preview.sessions.map((x) => x.id).sort()).toEqual(['in-folder', 'linked', 'on-item']);

    const [status, closed] = await s.call<{ worktree: Worktree; deletedFolder: boolean; archived: Session[] }>(
      'POST',
      `/worktrees/${worktree.id}/close`,
      {},
    );
    expect(status).toBe(200);
    expect(closed.deletedFolder).toBe(true);
    expect(closed.worktree.removedAt).toBe('2026-12-16T12:00:00.000Z');
    expect(closed.archived.map((x) => x.id).sort()).toEqual(['in-folder', 'linked', 'on-item']);
    expect(getSession(s.db, 'elsewhere')?.archivedAt).toBeNull();
    expect(existsSync(worktree.path)).toBe(false);
    expect(git(s.repoPath, 'worktree', 'list')).not.toContain('dark-theme');
    expect(git(s.repoPath, 'branch', '--list', 'feat/dark-theme')).toContain('feat/dark-theme');
    expect(getWorkItem(s.db, 'w')?.worktreeId).toBeNull();
    expect(await s.call('POST', `/worktrees/${worktree.id}/close`, {})).toEqual([
      404,
      { error: 'Not found or already closed' },
    ]);
    expect(await s.call('GET', `/worktrees/${worktree.id}/close`)).toEqual([
      404,
      { error: 'Not found or already closed' },
    ]);
    // The work item can get a fresh worktree on the same branch, in the same record.
    const [again, reopened] = await s.call<Worktree>('POST', '/work-items/w/worktree');
    expect(again).toBe(201);
    expect(reopened).toMatchObject({ id: worktree.id, removedAt: null, createdByApp: true });
    expect(getWorkItem(s.db, 'w')?.worktreeId).toBe(worktree.id);
    // Another work item on the same branch can't open the same folder twice.
    createWorkItem(s.db, { id: 'w2', featureId: 'f', repoId: 'repo-12345678-x', branch: 'feat/dark-theme', order: 1 });
    expect(await s.call('POST', '/work-items/w2/worktree')).toEqual([
      409,
      { error: 'That folder is already an open worktree' },
    ]);
  });

  it('refuses to delete uncommitted or unpushed work unless forced', async () => {
    const s = setup();
    const [, worktree] = await s.call<Worktree>('POST', '/work-items/w/worktree');
    createSession(s.db, { id: 'busy', engine: 'fake', title: 'Busy', cwd: worktree.path });
    writeFileSync(join(worktree.path, 'new.txt'), 'x');
    writeFileSync(join(worktree.path, 'README.md'), 'changed\n');
    const refused = await s.call<{ error: string; problems: string[] }>('POST', `/worktrees/${worktree.id}/close`, {});
    expect(refused).toEqual([409, { error: 'Not closed: 2 uncommitted changes', problems: ['2 uncommitted changes'] }]);
    expect(s.archived).toEqual([]);
    expect(existsSync(worktree.path)).toBe(true);

    git(worktree.path, 'add', '.');
    git(worktree.path, 'commit', '-q', '-m', 'local only');
    const [, preview] = await s.call<WorktreeClosePreview>('GET', `/worktrees/${worktree.id}/close`);
    expect(preview.problems).toEqual(['1 commit not pushed or merged']);
    git(worktree.path, 'push', '-q', 'origin', 'feat/dark-theme');
    writeFileSync(join(worktree.path, 'scratch.txt'), 'x');
    expect((await s.call<WorktreeClosePreview>('GET', `/worktrees/${worktree.id}/close`))[1].problems).toEqual([
      '1 uncommitted change',
    ]);

    const [status, closed] = await s.call<{ deletedFolder: boolean }>('POST', `/worktrees/${worktree.id}/close`, {
      force: true,
    });
    expect(status).toBe(200);
    expect(closed.deletedFolder).toBe(true);
    expect(s.archived).toEqual(['busy']);
    expect(existsSync(worktree.path)).toBe(false);
  });

  it('counts only commits on neither a remote nor the default branch', async () => {
    const s = setup();
    git(s.repoPath, 'remote', 'remove', 'origin');
    const [, worktree] = await s.call<Worktree>('POST', '/work-items/w/worktree');
    const problems = async () =>
      (await s.call<WorktreeClosePreview>('GET', `/worktrees/${worktree.id}/close`))[1].problems;
    // A fresh branch holds only main's commits, even with no remote at all.
    expect(await problems()).toEqual([]);
    git(worktree.path, 'commit', '-q', '--allow-empty', '-m', 'mine');
    git(worktree.path, 'commit', '-q', '--allow-empty', '-m', 'mine too');
    expect(await problems()).toEqual(['2 commits not pushed or merged']);
    git(s.repoPath, 'merge', '-q', '--ff-only', 'feat/dark-theme');
    expect(await problems()).toEqual([]);
    // Without the default branch to compare with, every commit not on a remote counts.
    s.db.update(repos).set({ defaultBranch: 'gone' }).run();
    expect(await problems()).toEqual(['3 commits not pushed or merged']);
  });

  it('tracks a branch that only the remote has', async () => {
    const s = setup();
    git(s.repoPath, 'checkout', '-q', '-b', 'feat/dark-theme');
    git(s.repoPath, 'commit', '-q', '--allow-empty', '-m', 'pushed work');
    git(s.repoPath, 'push', '-q', 'origin', 'feat/dark-theme');
    git(s.repoPath, 'checkout', '-q', 'main');
    git(s.repoPath, 'branch', '-q', '-D', 'feat/dark-theme');
    const [status, worktree] = await s.call<Worktree>('POST', '/work-items/w/worktree');
    expect(status).toBe(201);
    expect(git(worktree.path, 'log', '-1', '--format=%s').trim()).toBe('pushed work');
    expect(git(worktree.path, 'rev-parse', '--abbrev-ref', '@{upstream}').trim()).toBe('origin/feat/dark-theme');
  });

  it('closes a worktree whose folder was deleted by hand, and can make it again', async () => {
    const s = setup();
    const [, worktree] = await s.call<Worktree>('POST', '/work-items/w/worktree');
    rmSync(worktree.path, { recursive: true, force: true });
    const [status, closed] = await s.call<{ deletedFolder: boolean }>('POST', `/worktrees/${worktree.id}/close`, {});
    expect(status).toBe(200);
    expect(closed.deletedFolder).toBe(true);
    expect(git(s.repoPath, 'worktree', 'list')).not.toContain('dark-theme');
    expect((await s.call('POST', '/work-items/w/worktree'))[0]).toBe(201);
  });

  it('looks again after stopping sessions, and keeps the folder if one wrote something meanwhile', async () => {
    let path = '';
    const s = setup(() => writeFileSync(join(path, 'late.txt'), 'x'));
    const [, worktree] = await s.call<Worktree>('POST', '/work-items/w/worktree');
    path = worktree.path;
    createSession(s.db, { id: 'writer', engine: 'fake', title: 'Writer', cwd: path });
    expect(await s.call('POST', `/worktrees/${worktree.id}/close`, {})).toEqual([
      409,
      { error: 'Sessions archived, but not deleted: 1 uncommitted change', problems: ['1 uncommitted change'] },
    ]);
    expect(s.archived).toEqual(['writer']);
    expect(existsSync(join(path, 'late.txt'))).toBe(true);
    expect(getWorktree(s.db, worktree.id)?.removedAt).toBeNull();
    // Forcing it then deletes the folder; there are no sessions left to stop.
    expect((await s.call('POST', `/worktrees/${worktree.id}/close`, { force: true }))[0]).toBe(200);
    expect(existsSync(path)).toBe(false);
  });

  it('only closes a worktree it did not create: sessions archived, folder kept', async () => {
    const s = setup();
    const worktree = createWorktree(s.db, {
      id: 'mine',
      repoId: 'repo-12345678-x',
      path: s.repoPath,
      branch: 'main',
      label: 'main',
      createdByApp: false,
    });
    writeFileSync(join(s.repoPath, 'dirty.txt'), 'x');
    createSession(s.db, { id: 'here', engine: 'fake', title: 'Here', cwd: s.repoPath });
    const [, preview] = await s.call<WorktreeClosePreview>('GET', '/worktrees/mine/close');
    expect(preview).toEqual({
      worktree,
      deletesFolder: false,
      problems: [],
      sessions: [{ id: 'here', title: 'Here' }],
    });
    const [status, closed] = await s.call<{ deletedFolder: boolean }>('POST', '/worktrees/mine/close', {});
    expect(status).toBe(200);
    expect(closed.deletedFolder).toBe(false);
    expect(existsSync(join(s.repoPath, 'dirty.txt'))).toBe(true);
    expect(getWorktree(s.db, 'mine')?.removedAt).not.toBeNull();
  });

  it('closes an app worktree whose folder is already gone, and reports git failures', async () => {
    const s = setup();
    const [, worktree] = await s.call<Worktree>('POST', '/work-items/w/worktree');
    git(s.repoPath, 'worktree', 'remove', worktree.path);
    const [, preview] = await s.call<WorktreeClosePreview>('GET', `/worktrees/${worktree.id}/close`);
    expect(preview.problems).toEqual([]);
    expect((await s.call('POST', `/worktrees/${worktree.id}/close`, {}))[0]).toBe(200);

    const broken = createWorktree(s.db, {
      id: 'broken',
      repoId: 'repo-12345678-x',
      path: join(s.dir, 'not-a-repo'),
      branch: 'x',
      label: 'x',
      createdByApp: true,
    });
    execFileSync('mkdir', ['-p', broken.path]);
    const [status, body] = await s.call<{ error: string }>('GET', '/worktrees/broken/close');
    expect(status).toBe(502);
    expect(body.error).toMatch(/^Couldn't check the worktree: /);
    expect((await s.call<{ error: string }>('POST', '/worktrees/broken/close', {}))[0]).toBe(502);
    expect(await s.call('POST', '/worktrees/broken/close', { force: 'yes' })).toEqual([
      400,
      { error: 'Expected { force?: boolean }' },
    ]);
  });
});
