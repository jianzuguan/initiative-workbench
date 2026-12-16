import type { Repo, Worktree } from '@iw/shared';
import { eq } from 'drizzle-orm';
import type { Db } from '../db/open.ts';
import { repos, worktrees } from '../db/schema.ts';

export function createRepo(db: Db, values: Repo): Repo {
  return db.insert(repos).values(values).returning().get();
}

export function getRepo(db: Db, id: string): Repo | undefined {
  return db.select().from(repos).where(eq(repos.id, id)).get();
}

export function getRepoByPath(db: Db, path: string): Repo | undefined {
  return db.select().from(repos).where(eq(repos.path, path)).get();
}

export function createWorktree(
  db: Db,
  values: Pick<Worktree, 'id' | 'repoId' | 'path' | 'branch' | 'label' | 'createdByApp'>,
): Worktree {
  return db.insert(worktrees).values(values).returning().get();
}

export function getWorktree(db: Db, id: string): Worktree | undefined {
  return db.select().from(worktrees).where(eq(worktrees.id, id)).get();
}

export function getWorktreeByPath(db: Db, path: string): Worktree | undefined {
  return db.select().from(worktrees).where(eq(worktrees.path, path)).get();
}

export function listRepos(db: Db): Repo[] {
  return db.select().from(repos).all();
}
