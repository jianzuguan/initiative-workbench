import type { Session, StoredEvent } from '@iw/shared';
import { eq } from 'drizzle-orm';
import type { Db } from '../db/open.ts';
import { sessions } from '../db/schema.ts';
import { eventAt, lastSeq } from './events.ts';
import { createSession, getSession } from './sessions.ts';

/**
 * Creates a branch of `parent`: a node nested under it, same working folder, the engine conversation already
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
      forkedFromId: parent.id,
      forkedFromSeq: branch.atSeq ?? lastSeq(db, parent.id),
    });
    return session;
  });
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
 * message ids, so a fork at one of them must be made from the source. Walks up to the chat it was
 * forked from while the event at `atSeq` is that chat's too: read through it (at or before the fork point), or,
 * for a fork made before forks read through, copied from it unchanged (same body and time).
 */
export function turnOwner(db: Db, session: Session, atSeq: number): Session {
  let current = session;
  const source = (of: Session) => getSession(db, of.forkedFromId ?? '');
  for (let parent = source(current); parent; parent = source(current)) {
    const own = eventAt(db, current.id, atSeq);
    const theirs = eventAt(db, parent.id, atSeq);
    const inherited =
      own !== undefined &&
      own.createdAt === theirs?.createdAt &&
      JSON.stringify(own.body) === JSON.stringify(theirs.body);
    if (!inherited) break;
    current = parent;
  }
  return current;
}
