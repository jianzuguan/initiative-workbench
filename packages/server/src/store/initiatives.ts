import type { Initiative } from '@iw/shared';
import { asc, eq } from 'drizzle-orm';
import type { Db } from '../db/open.ts';
import { initiatives } from '../db/schema.ts';
import { hasValues } from './has-values.ts';

type Insert = Pick<Initiative, 'id' | 'slug' | 'name' | 'description' | 'cwd' | 'order'>;

export function createInitiative(db: Db, values: Insert): Initiative {
  return db.insert(initiatives).values(values).returning().get();
}

export function getInitiative(db: Db, id: string): Initiative | undefined {
  return db.select().from(initiatives).where(eq(initiatives.id, id)).get();
}

export function getInitiativeBySlug(db: Db, slug: string): Initiative | undefined {
  return db.select().from(initiatives).where(eq(initiatives.slug, slug)).get();
}

export function listInitiatives(db: Db): Initiative[] {
  return db.select().from(initiatives).orderBy(asc(initiatives.order)).all();
}

export function updateInitiative(
  db: Db,
  id: string,
  values: Partial<Pick<Initiative, 'name' | 'description' | 'cwd' | 'order' | 'archivedAt'>>,
): Initiative | undefined {
  if (!hasValues(values)) return getInitiative(db, id);
  return db.update(initiatives).set(values).where(eq(initiatives.id, id)).returning().get();
}
