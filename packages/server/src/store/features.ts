import type { Feature, FeatureStatus } from '@iw/shared';
import { asc, eq } from 'drizzle-orm';
import type { Db } from '../db/open.ts';
import { features } from '../db/schema.ts';
import { hasValues } from './has-values.ts';

type Row = typeof features.$inferSelect;

const toFeature = (row: Row): Feature => ({ ...row, statusOverride: row.statusOverride as FeatureStatus | null });

export function createFeature(
  db: Db,
  values: Pick<Feature, 'id' | 'initiativeId' | 'name' | 'description' | 'order'>,
): Feature {
  return toFeature(db.insert(features).values(values).returning().get());
}

export function getFeature(db: Db, id: string): Feature | undefined {
  const row = db.select().from(features).where(eq(features.id, id)).get();
  return row && toFeature(row);
}

export function listFeatures(db: Db): Feature[] {
  return db.select().from(features).orderBy(asc(features.order)).all().map(toFeature);
}

export function updateFeature(
  db: Db,
  id: string,
  values: Partial<Pick<Feature, 'name' | 'description' | 'statusOverride' | 'order' | 'closedAt'>>,
): Feature | undefined {
  if (!hasValues(values)) return getFeature(db, id);
  const row = db.update(features).set(values).where(eq(features.id, id)).returning().get();
  return row && toFeature(row);
}
