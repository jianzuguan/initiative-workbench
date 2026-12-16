import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { CloseWorktreeRequest, type Session, type Worktree, type WorktreeClosePreview } from '@iw/shared';
import { Hono } from 'hono';
import type { Db } from '../db/open.ts';
import {
  addWorktree,
  appWorktreePath,
  closeProblems,
  pruneWorktrees,
  type RunGit,
  removeWorktree,
  worktreeState,
} from '../git/worktrees.ts';
import { createWorktree, getRepo, getWorktree, getWorktreeByPath } from '../store/repos.ts';
import { getWorkItem } from '../store/work-items.ts';
import {
  markWorktreeRemoved,
  reopenWorktree,
  sessionsInWorktree,
  setWorkItemWorktree,
} from '../store/worktree-close.ts';

export type WorkspaceDeps = {
  db: Db;
  git: RunGit;
  /** Where app-created worktrees go (`paths.worktrees`). */
  worktreesRoot: string;
  /** Archives a session and its branches and stops their processes, like the Archive button. */
  archive(sessionId: string): Promise<Session[]>;
  onTreeChanged(): void;
  exists?: (path: string) => boolean;
  now?: () => Date;
};

/**
 * Workspaces: a work item's own worktree, made by the app, and closing one. Closing archives the
 * sessions working in it and deletes the folder, but only one the app created, and only when
 * nothing would be lost unless you force it.
 */
export function workspaceRoutes(deps: WorkspaceDeps): Hono {
  const api = new Hono();
  const exists = deps.exists ?? existsSync;
  const now = deps.now ?? (() => new Date());

  const preview = async (worktree: Worktree): Promise<WorktreeClosePreview> => {
    const deletesFolder = worktree.createdByApp;
    const defaultBranch = getRepo(deps.db, worktree.repoId)?.defaultBranch ?? 'main';
    const state = deletesFolder
      ? await worktreeState(deps.git, worktree.path, exists(worktree.path), defaultBranch)
      : undefined;
    return {
      worktree,
      deletesFolder,
      problems: state ? closeProblems(state) : [],
      sessions: sessionsInWorktree(deps.db, worktree).map((s) => ({ id: s.id, title: s.title })),
    };
  };
  const open = (id: string) => {
    const worktree = getWorktree(deps.db, id);
    return worktree && !worktree.removedAt ? worktree : undefined;
  };

  // Makes a worktree for the work item's branch (new branches start from the repo's default branch).
  api.post('/work-items/:id/worktree', async (c) => {
    const item = getWorkItem(deps.db, c.req.param('id'));
    const repo = item && getRepo(deps.db, item.repoId);
    if (!item || !repo) return c.json({ error: 'Not found' }, 404);
    if (item.worktreeId) return c.json({ error: 'This branch already has a worktree' }, 409);
    const path = appWorktreePath(deps.worktreesRoot, repo, item.branch);
    const before = getWorktreeByPath(deps.db, path);
    if (before && !before.removedAt) return c.json({ error: 'That folder is already an open worktree' }, 409);
    try {
      await addWorktree(deps.git, repo.path, { path, branch: item.branch, base: repo.defaultBranch });
    } catch (error) {
      return c.json({ error: `Couldn't create the worktree: ${(error as Error).message}` }, 400);
    }
    // A closed worktree at the same path is opened again rather than recorded twice.
    const worktree = before
      ? reopenWorktree(deps.db, before.id, item.branch)
      : createWorktree(deps.db, {
          id: randomUUID(),
          repoId: repo.id,
          path,
          branch: item.branch,
          label: item.branch,
          createdByApp: true,
        });
    if (!worktree) return c.json({ error: 'Not found' }, 404);
    setWorkItemWorktree(deps.db, item.id, worktree.id);
    deps.onTreeChanged();
    return c.json(worktree, 201);
  });

  api.get('/worktrees/:id/close', async (c) => {
    const worktree = open(c.req.param('id'));
    if (!worktree) return c.json({ error: 'Not found or already closed' }, 404);
    try {
      return c.json(await preview(worktree));
    } catch (error) {
      return c.json({ error: `Couldn't check the worktree: ${(error as Error).message}` }, 502);
    }
  });

  api.post('/worktrees/:id/close', async (c) => {
    const parsed = CloseWorktreeRequest.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ error: 'Expected { force?: boolean }' }, 400);
    const worktree = open(c.req.param('id'));
    if (!worktree) return c.json({ error: 'Not found or already closed' }, 404);
    let check: WorktreeClosePreview;
    try {
      check = await preview(worktree);
    } catch (error) {
      return c.json({ error: `Couldn't check the worktree: ${(error as Error).message}` }, 502);
    }
    if (check.problems.length && !parsed.data.force) {
      return c.json({ error: `Not closed: ${check.problems.join(' and ')}`, problems: check.problems }, 409);
    }
    // Sessions stop first, so nothing is writing in the folder while it is deleted.
    const archived = (await Promise.all(check.sessions.map((s) => deps.archive(s.id)))).flat();
    const repoPath = getRepo(deps.db, worktree.repoId)?.path ?? worktree.path;
    if (check.deletesFolder && !exists(worktree.path)) {
      // Deleted by hand: git still lists it until pruned, which would block a new worktree there.
      await pruneWorktrees(deps.git, repoPath).catch(() => undefined);
    }
    if (check.deletesFolder && exists(worktree.path)) {
      // A session may have written something between the check and stopping it: look again.
      const again = parsed.data.force ? [] : (await preview(worktree).catch(() => check)).problems;
      if (again.length) {
        deps.onTreeChanged();
        return c.json({ error: `Sessions archived, but not deleted: ${again.join(' and ')}`, problems: again }, 409);
      }
      try {
        await removeWorktree(
          deps.git,
          getRepo(deps.db, worktree.repoId)?.path ?? worktree.path,
          worktree.path,
          parsed.data.force,
        );
      } catch (error) {
        deps.onTreeChanged();
        return c.json({ error: `Sessions archived, but the folder was not deleted: ${(error as Error).message}` }, 502);
      }
    }
    const closed = markWorktreeRemoved(deps.db, worktree.id, now().toISOString());
    deps.onTreeChanged();
    return c.json({ worktree: closed, deletedFolder: check.deletesFolder, archived });
  });

  return api;
}
