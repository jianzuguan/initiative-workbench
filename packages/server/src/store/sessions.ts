import type { Session, SessionStatus } from '@iw/shared';
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import type { Db } from '../db/open.ts';
import { sessions } from '../db/schema.ts';

type Row = typeof sessions.$inferSelect;

const toSession = (row: Row): Session => ({ ...row, status: row.status as SessionStatus });

export type Placement = Pick<Session, 'initiativeId' | 'groupId' | 'featureId'>;

/**
 * The sessions sharing a tree position with `placement`, in the tree's rule: a session sits under
 * its feature, else its group, else its initiative (or Unsorted).
 */
export function siblingSessions(db: Db, placement: Placement): { id: string; order: number }[] {
  const where = placement.featureId
    ? eq(sessions.featureId, placement.featureId)
    : placement.groupId
      ? and(eq(sessions.groupId, placement.groupId), isNull(sessions.featureId))
      : and(
          placement.initiativeId ? eq(sessions.initiativeId, placement.initiativeId) : isNull(sessions.initiativeId),
          isNull(sessions.groupId),
          isNull(sessions.featureId),
        );
  return db.select({ id: sessions.id, order: sessions.order }).from(sessions).where(where).all();
}

/** Order for a new last child among the given siblings. */
export const nextOrder = (rows: { order: number }[]) => Math.max(-1, ...rows.map((r) => r.order)) + 1;

export function createSession(
  db: Db,
  values: { id: string; engine: string; title: string; cwd: string } & Partial<Placement & Pick<Session, 'order'>>,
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
  values: Partial<Pick<Session, 'status' | 'engine' | 'engineSessionId' | 'closedAt' | 'order'> & Placement>,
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
