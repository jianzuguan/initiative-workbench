import type { PrState, WorkItem } from '@iw/shared';
import { asc } from 'drizzle-orm';
import type { Db } from '../db/open.ts';
import { workItems } from '../db/schema.ts';

type Row = typeof workItems.$inferSelect;

const toWorkItem = (row: Row): WorkItem => ({ ...row, prState: row.prState as PrState | null });

export function createWorkItem(db: Db, values: typeof workItems.$inferInsert): WorkItem {
  return toWorkItem(db.insert(workItems).values(values).returning().get());
}

export function listWorkItems(db: Db): WorkItem[] {
  return db.select().from(workItems).orderBy(asc(workItems.order)).all().map(toWorkItem);
}
