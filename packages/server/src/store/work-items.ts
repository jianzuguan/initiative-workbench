import type { PrState, WorkItem } from '@iw/shared';
import { asc, eq } from 'drizzle-orm';
import type { Db } from '../db/open.ts';
import { sessions, workItems } from '../db/schema.ts';

type Row = typeof workItems.$inferSelect;

const toWorkItem = (row: Row): WorkItem => ({ ...row, prState: row.prState as PrState | null });

export function createWorkItem(db: Db, values: typeof workItems.$inferInsert): WorkItem {
  return toWorkItem(db.insert(workItems).values(values).returning().get());
}

export function listWorkItems(db: Db): WorkItem[] {
  return db.select().from(workItems).orderBy(asc(workItems.order)).all().map(toWorkItem);
}

export function getWorkItem(db: Db, id: string): WorkItem | undefined {
  const row = db.select().from(workItems).where(eq(workItems.id, id)).get();
  return row && toWorkItem(row);
}

export function updateWorkItem(
  db: Db,
  id: string,
  values: Partial<Pick<WorkItem, 'prNumber' | 'prUrl' | 'prState' | 'prCheckedAt'>>,
): void {
  db.update(workItems).set(values).where(eq(workItems.id, id)).run();
}

/** Removes a work item; sessions on it and branches stacked on it are kept and let go of it. */
export function deleteWorkItem(db: Db, id: string): boolean {
  return db.transaction(() => {
    db.update(sessions).set({ workItemId: null }).where(eq(sessions.workItemId, id)).run();
    db.update(workItems).set({ stackedOnWorkItemId: null }).where(eq(workItems.stackedOnWorkItemId, id)).run();
    return db.delete(workItems).where(eq(workItems.id, id)).run().changes > 0;
  });
}
