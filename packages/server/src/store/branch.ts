import type { Session } from '@iw/shared';
import { eq, inArray } from 'drizzle-orm';
import type { Db } from '../db/open.ts';
import { sessions } from '../db/schema.ts';
import { copyEvents } from './events.ts';
import { childSessions, createSession, getSession, nextOrder, sessionSubtree } from './sessions.ts';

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
 * Archives (or, with `null`, restores) a session together with every branch below it, so a branch
 * never shows without its parent. Returns the sessions changed.
 */
export function setArchived(db: Db, id: string, archivedAt: string | null): Session[] {
  const ids = sessionSubtree(db, id).map((s) => s.id);
  if (!ids.length) return [];
  db.update(sessions).set({ archivedAt }).where(inArray(sessions.id, ids)).run();
  return ids.flatMap((sessionId) => getSession(db, sessionId) ?? []);
}

/** Turns a temporary branch into a kept one. */
export function keepBranch(db: Db, id: string): Session {
  db.update(sessions).set({ kind: 'branch' }).where(eq(sessions.id, id)).run();
  return getSession(db, id) as Session;
}
