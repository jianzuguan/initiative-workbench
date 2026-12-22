import type { Session, SessionKind, SessionStatus, SessionView } from '@iw/shared';
import { and, desc, eq, inArray, isNotNull, isNull, notInArray } from 'drizzle-orm';
import type { Db } from '../db/open.ts';
import { nodes, sessions } from '../db/schema.ts';

type Row = typeof sessions.$inferSelect;

const toSession = ({ terminalMark: _, ...row }: Row): Session => ({
  ...row,
  status: row.status as SessionStatus,
  kind: row.kind as SessionKind,
  view: row.view as SessionView,
});

/**
 * The live sessions directly under `parentId` (null: Unsorted), which share one order. A terminal that a node was
 * turned into is not among them: it is drawn as that node.
 */
export function siblingSessions(db: Db, parentId: string | null): { id: string; order: number }[] {
  return db
    .select({ id: sessions.id, order: sessions.order })
    .from(sessions)
    .where(
      and(
        parentId ? eq(sessions.parentId, parentId) : isNull(sessions.parentId),
        isNull(sessions.archivedAt),
        notInArray(sessions.id, db.select({ id: nodes.terminalId }).from(nodes).where(isNotNull(nodes.terminalId))),
      ),
    )
    .all();
}

/** The sessions directly under a session: its forks and any chats or terminals put there (archived ones too). */
export function childSessions(db: Db, parentId: string): Session[] {
  return db.select().from(sessions).where(eq(sessions.parentId, parentId)).all().map(toSession);
}

/** A session and every session directly below it, parents first. */
export function sessionSubtree(db: Db, id: string): Session[] {
  const root = getSession(db, id);
  if (!root) return [];
  const all = [root];
  // Iterating while appending visits the branches as they are found, level by level.
  for (const session of all) all.push(...childSessions(db, session.id));
  return all;
}

/** Order for a new last child among the given siblings. */
export const nextOrder = (rows: { order: number }[]) => Math.max(-1, ...rows.map((r) => r.order)) + 1;

export function createSession(
  db: Db,
  values: { id: string; engine: string; title: string; cwd: string } & Partial<
    Pick<Session, 'parentId' | 'order' | 'workItemId' | 'kind' | 'engineSessionId'>
  >,
): Session {
  const row = db
    .insert(sessions)
    .values({ ...values, status: 'idle' })
    .returning()
    .get();
  return toSession(row);
}

export function getSession(db: Db, id: string): Session | undefined {
  const row = db.select().from(sessions).where(eq(sessions.id, id)).get();
  return row && toSession(row);
}

export function listSessions(db: Db): Session[] {
  return db.select().from(sessions).orderBy(desc(sessions.createdAt)).all().map(toSession);
}

export function updateSession(
  db: Db,
  id: string,
  values: Partial<
    Pick<
      Session,
      | 'title'
      | 'status'
      | 'engine'
      | 'engineSessionId'
      | 'closedAt'
      | 'order'
      | 'kind'
      | 'archivedAt'
      | 'parentId'
      | 'workItemId'
      | 'view'
    >
  > & { terminalMark?: string | null },
): Session {
  return toSession(db.update(sessions).set(values).where(eq(sessions.id, id)).returning().get());
}

/** On boot nothing is running yet, so sessions that were mid-turn when the server stopped are marked stopped. */
export function markInterruptedSessions(db: Db): void {
  db.update(sessions)
    .set({ status: 'stopped' })
    .where(inArray(sessions.status, ['working', 'needs_input']))
    .run();
}

/** Where the chat's transcript stood when its terminal view opened (see `sessions.terminalMark`). */
export function getTerminalMark(db: Db, id: string): string | null {
  return db.select({ mark: sessions.terminalMark }).from(sessions).where(eq(sessions.id, id)).get()?.mark ?? null;
}
