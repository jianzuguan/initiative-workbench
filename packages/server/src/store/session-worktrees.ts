import type { Worktree } from '@iw/shared';
import { and, eq } from 'drizzle-orm';
import type { Db } from '../db/open.ts';
import { sessionWorktrees, worktrees } from '../db/schema.ts';

/** Links a session to a worktree. Linking twice is a no-op. */
export function linkWorktree(db: Db, sessionId: string, worktreeId: string): void {
  db.insert(sessionWorktrees).values({ sessionId, worktreeId }).onConflictDoNothing().run();
}

/** Returns whether a link was removed. */
export function unlinkWorktree(db: Db, sessionId: string, worktreeId: string): boolean {
  const where = and(eq(sessionWorktrees.sessionId, sessionId), eq(sessionWorktrees.worktreeId, worktreeId));
  return db.delete(sessionWorktrees).where(where).run().changes > 0;
}

export function listSessionWorktrees(db: Db, sessionId: string): Worktree[] {
  return db
    .select({ worktree: worktrees })
    .from(sessionWorktrees)
    .innerJoin(worktrees, eq(worktrees.id, sessionWorktrees.worktreeId))
    .where(eq(sessionWorktrees.sessionId, sessionId))
    .all()
    .map((row) => row.worktree);
}
