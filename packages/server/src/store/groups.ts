import type { Group } from '@iw/shared';
import { asc, eq } from 'drizzle-orm';
import type { Db } from '../db/open.ts';
import { groups } from '../db/schema.ts';
import { hasValues } from './has-values.ts';

export function createGroup(db: Db, values: Pick<Group, 'id' | 'initiativeId' | 'parentGroupId' | 'name' | 'order'>) {
  return db.insert(groups).values(values).returning().get();
}

export function getGroup(db: Db, id: string): Group | undefined {
  return db.select().from(groups).where(eq(groups.id, id)).get();
}

export function listGroups(db: Db): Group[] {
  return db.select().from(groups).orderBy(asc(groups.order)).all();
}

export function updateGroup(
  db: Db,
  id: string,
  values: Partial<Pick<Group, 'name' | 'parentGroupId' | 'order' | 'archivedAt'>>,
): Group | undefined {
  if (!hasValues(values)) return getGroup(db, id);
  return db.update(groups).set(values).where(eq(groups.id, id)).returning().get();
}
