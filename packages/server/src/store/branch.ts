import type { Session } from '@iw/shared';
import { eq, inArray } from 'drizzle-orm';
import type { Db } from '../db/open.ts';
import { sessions } from '../db/schema.ts';
import { copyEvents } from './events.ts';
import { childSessions, createSession, getSession, nextOrder, sessionSubtree, siblingSessions } from './sessions.ts';

/**
 * Creates a branch of `parent`: same place in the tree, same working folder, the parent's history
 * copied in, and the engine conversation already forked (`engineSessionId`). One transaction.
 */
export function createBranch(
  db: Db,
  parent: Session,
  branch: { id: string; engineSessionId: string; title: string; temporary: boolean },
): Session {
  return db.transaction(() => {
    const session = createSession(db, {
      id: branch.id,
      engine: parent.engine,
      engineSessionId: branch.engineSessionId,
      title: branch.title,
      cwd: parent.cwd,
      initiativeId: parent.initiativeId,
      directionId: parent.directionId,
      groupId: parent.groupId,
      featureId: parent.featureId,
      workItemId: parent.workItemId,
      kind: branch.temporary ? 'temp' : 'branch',
      parentSessionId: parent.id,
      order: nextOrder(childSessions(db, parent.id)),
    });
    copyEvents(db, parent.id, session.id);
    return session;
  });
}

/**
 * Archives a session together with every branch below it that is still live, so a branch never
 * shows without its parent. They all get the same time, which is how restoring finds them.
 * Returns the sessions changed.
 */
export function archiveSession(db: Db, id: string, archivedAt: string): Session[] {
  const ids = sessionSubtree(db, id)
    .filter((s) => !s.archivedAt)
    .map((s) => s.id);
  db.update(sessions).set({ archivedAt }).where(inArray(sessions.id, ids)).run();
  return ids.flatMap((sessionId) => getSession(db, sessionId) ?? []);
}

/**
 * Restores what one archive took away: the session and the branches archived with it, not ones
 * archived on their own before. A top-level session goes last in its place, since its old
 * position may have been taken meanwhile. Returns the sessions changed.
 */
export function restoreSession(db: Db, id: string): Session[] {
  const [root, ...below] = sessionSubtree(db, id);
  if (!root?.archivedAt) return [];
  const ids = [root, ...below].filter((s) => s.archivedAt === root.archivedAt).map((s) => s.id);
  db.transaction(() => {
    if (!root.parentSessionId) {
      const order = nextOrder(siblingSessions(db, root));
      db.update(sessions).set({ order }).where(eq(sessions.id, root.id)).run();
    }
    db.update(sessions).set({ archivedAt: null }).where(inArray(sessions.id, ids)).run();
  });
  return ids.flatMap((sessionId) => getSession(db, sessionId) ?? []);
}

/** Turns a temporary branch into a kept one. */
export function keepBranch(db: Db, id: string): Session {
  db.update(sessions).set({ kind: 'branch' }).where(eq(sessions.id, id)).run();
  return getSession(db, id) as Session;
}
