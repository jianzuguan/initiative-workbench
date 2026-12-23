import type { Session, SessionKind, SessionStatus, SessionView } from '@iw/shared';
import { desc, eq, inArray } from 'drizzle-orm';
import type { Db } from '../db/open.ts';
import { nodes, sessions } from '../db/schema.ts';
import { createNode } from './nodes.ts';

type Joined = { sessions: typeof sessions.$inferSelect; nodes: typeof nodes.$inferSelect };

/** A session as the rest of the app sees it: its own row, with the name and archiving of the node that holds it. */
const toSession = ({ sessions: { terminalMark, ...row }, nodes: node }: Joined): Session => ({
  ...row,
  title: node.name,
  archivedAt: node.archivedAt,
  status: row.status as SessionStatus,
  kind: row.kind as SessionKind,
  view: row.view as SessionView,
  hasConversation: row.view === 'chat' || row.engineSessionId !== null || terminalMark !== null,
});

const joined = (db: Db) => db.select().from(sessions).innerJoin(nodes, eq(nodes.id, sessions.id));

type NewSession = { engine: string; cwd: string } & Partial<
  Pick<Session, 'workItemId' | 'kind' | 'engineSessionId' | 'forkedFromId' | 'forkedFromSeq' | 'view'>
>;

/** Puts a chat or terminal in a node that holds none. */
export function holdSession(db: Db, nodeId: string, values: NewSession): Session {
  db.insert(sessions)
    .values({ ...values, id: nodeId, status: 'idle' })
    .run();
  return getSession(db, nodeId) as Session;
}

/** Makes a node named `title` under `parentId`, holding a new chat or terminal. */
export function createSession(
  db: Db,
  {
    id,
    title,
    parentId,
    order,
    ...values
  }: NewSession & {
    id: string;
    title: string;
    parentId?: string | null;
    order?: number;
  },
): Session {
  return db.transaction(() => {
    createNode(db, { id, name: title, parentId: parentId ?? null, ...(order === undefined ? {} : { order }) });
    return holdSession(db, id, values);
  });
}

export function getSession(db: Db, id: string): Session | undefined {
  const row = joined(db).where(eq(sessions.id, id)).get();
  return row && toSession(row);
}

/** The sessions among these node ids (a node may hold none), in the order given. */
export function sessionsIn(db: Db, ids: string[]): Session[] {
  return ids.flatMap((id) => getSession(db, id) ?? []);
}

export function listSessions(db: Db): Session[] {
  return joined(db).orderBy(desc(sessions.createdAt)).all().map(toSession);
}

export function updateSession(
  db: Db,
  id: string,
  values: Partial<Pick<Session, 'status' | 'engine' | 'engineSessionId' | 'cwd' | 'kind' | 'workItemId' | 'view'>> & {
    terminalMark?: string | null;
  },
): Session {
  db.update(sessions).set(values).where(eq(sessions.id, id)).run();
  return getSession(db, id) as Session;
}

/** On boot nothing is running yet, so sessions that were mid-turn when the server stopped are marked stopped. */
export function markInterruptedSessions(db: Db): void {
  db.update(sessions)
    .set({ status: 'stopped' })
    .where(inArray(sessions.status, ['working', 'needs_input']))
    .run();
}

/** Where the chat's transcript stood when it became a terminal (see `sessions.terminalMark`). */
export function getTerminalMark(db: Db, id: string): string | null {
  return db.select({ mark: sessions.terminalMark }).from(sessions).where(eq(sessions.id, id)).get()?.mark ?? null;
}
