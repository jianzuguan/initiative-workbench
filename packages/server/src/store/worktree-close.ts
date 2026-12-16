import { sep } from 'node:path';
import type { Session, Worktree } from '@iw/shared';
import { eq } from 'drizzle-orm';
import type { Db } from '../db/open.ts';
import { sessions, sessionWorktrees, workItems, worktrees } from '../db/schema.ts';
import { getSession } from './sessions.ts';

const inside = (cwd: string, path: string) => cwd === path || cwd.startsWith(path.endsWith(sep) ? path : path + sep);

/**
 * The live sessions working in a worktree: linked to it, on a work item that uses it, or running
 * in its folder. Closing the worktree archives these (with their branches).
 */
export function sessionsInWorktree(db: Db, worktree: Worktree): Session[] {
  const linked = db
    .select({ id: sessionWorktrees.sessionId })
    .from(sessionWorktrees)
    .where(eq(sessionWorktrees.worktreeId, worktree.id))
    .all()
    .map((r) => r.id);
  const items = new Set(
    db
      .select({ id: workItems.id })
      .from(workItems)
      .where(eq(workItems.worktreeId, worktree.id))
      .all()
      .map((r) => r.id),
  );
  const all = db.select().from(sessions).all();
  const ids = new Set([
    ...linked,
    ...all.filter((s) => (s.workItemId && items.has(s.workItemId)) || inside(s.cwd, worktree.path)).map((s) => s.id),
  ]);
  return [...ids]
    .flatMap((id) => getSession(db, id) ?? [])
    .filter((s) => !s.archivedAt)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** Marks a worktree closed; work items that used it let go of it, so a new one can be made later. */
export function markWorktreeRemoved(db: Db, id: string, at: string): Worktree | undefined {
  return db.transaction(() => {
    db.update(workItems).set({ worktreeId: null }).where(eq(workItems.worktreeId, id)).run();
    return db.update(worktrees).set({ removedAt: at }).where(eq(worktrees.id, id)).returning().get();
  });
}

/** Opens a closed worktree's record again for a new folder at the same path (paths are unique). */
export function reopenWorktree(db: Db, id: string, branch: string): Worktree | undefined {
  return db
    .update(worktrees)
    .set({ removedAt: null, branch, label: branch, createdByApp: true })
    .where(eq(worktrees.id, id))
    .returning()
    .get();
}

/** Opens a closed worktree's record again when its folder is registered again. */
export function reopenRegisteredWorktree(
  db: Db,
  id: string,
  values: { repoId: string; branch: string; label: string },
): Worktree | undefined {
  return db
    .update(worktrees)
    .set({ ...values, removedAt: null, createdByApp: false })
    .where(eq(worktrees.id, id))
    .returning()
    .get();
}

export function setWorkItemWorktree(db: Db, workItemId: string, worktreeId: string): void {
  db.update(workItems).set({ worktreeId }).where(eq(workItems.id, workItemId)).run();
}
