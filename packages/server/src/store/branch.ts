import type { Session, StoredEvent } from '@iw/shared';
import { eq, inArray } from 'drizzle-orm';
import type { Db } from '../db/open.ts';
import { sessions } from '../db/schema.ts';
import { eventAt, lastSeq } from './events.ts';
import { childSessions, createSession, getSession, nextOrder, sessionSubtree, siblingSessions } from './sessions.ts';

/**
 * Creates a branch of `parent`: nested under it, same working folder, the engine conversation already
 * forked (`engineSessionId`). Its history so far is the parent's, read through `forkedFromSeq`, not copied.
 */
export function createBranch(
  db: Db,
  parent: Session,
  branch: { id: string; engineSessionId: string; title: string; temporary: boolean; atSeq?: number },
): Session {
  return db.transaction(() => {
    const session = createSession(db, {
      id: branch.id,
      engine: parent.engine,
      engineSessionId: branch.engineSessionId,
      title: branch.title,
      cwd: parent.cwd,
      workItemId: parent.workItemId,
      kind: branch.temporary ? 'temp' : 'branch',
      parentId: parent.id,
      forkedFromSeq: branch.atSeq ?? lastSeq(db, parent.id),
      order: nextOrder(childSessions(db, parent.id)),
    });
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
 * archived on their own before. A session that isn't a fork goes last in its place, since its old
 * position may have been taken meanwhile. Returns the sessions changed.
 */
export function restoreSession(db: Db, id: string): Session[] {
  const [root, ...below] = sessionSubtree(db, id);
  if (!root?.archivedAt) return [];
  const ids = [root, ...below].filter((s) => s.archivedAt === root.archivedAt).map((s) => s.id);
  db.transaction(() => {
    if (root.kind !== 'branch' && root.kind !== 'temp') {
      const order = nextOrder(siblingSessions(db, root.parentId));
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

/**
 * Where to fork a conversation at the end of an earlier turn: the engine id of that turn's last
 * message from Claude, which the engine keeps up to and including. `atSeq` must be the seq of a
 * finished turn's `final` event in `history` (the parent's events, oldest first).
 */
export function turnEndMessage(history: StoredEvent[], atSeq: number): { upToMessageId: string } | { error: string } {
  const end = history.find((e) => e.seq === atSeq);
  if (end?.body.type !== 'final' || end.body.result !== 'success') {
    return { error: 'Fork from the end of a finished turn' };
  }
  for (let i = history.indexOf(end) - 1; i >= 0; i -= 1) {
    const body = history[i]?.body;
    if (!body || body.type === 'user_message' || body.type === 'final') break;
    if (body.type === 'text' && !body.fromSubagent) {
      // A text block's id is `<engine message id>:<block index>`.
      return { upToMessageId: body.messageId.split(':')[0] as string };
    }
  }
  return { error: 'That turn has no answer to fork from' };
}

/**
 * The session whose own engine conversation holds the turn ending at `atSeq` in `session`'s history.
 * A fork's inherited turns live in its source's conversation: the engine gave the fork's copies new
 * message ids, so a fork at one of them must be made from the source. Walks up to the parent chat
 * while the event at `atSeq` is the parent's too: read through it (at or before the fork point), or,
 * for a fork made before forks read through, copied from it unchanged (same body and time).
 */
export function turnOwner(db: Db, session: Session, atSeq: number): Session {
  let current = session;
  // A chat's parent is a node, or for a fork the chat it came from; only a chat has events.
  for (let parent = getSession(db, current.parentId ?? ''); parent; parent = getSession(db, current.parentId ?? '')) {
    const own = eventAt(db, current.id, atSeq);
    const source = eventAt(db, parent.id, atSeq);
    const inherited =
      own !== undefined &&
      own.createdAt === source?.createdAt &&
      JSON.stringify(own.body) === JSON.stringify(source.body);
    if (!inherited) break;
    current = parent;
  }
  return current;
}
