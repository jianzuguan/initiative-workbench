import type { Direction, DirectionState } from '@iw/shared';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { Db } from '../db/open.ts';
import { directions } from '../db/schema.ts';
import { hasValues } from './has-values.ts';

type Row = typeof directions.$inferSelect;

const toDirection = (row: Row): Direction => ({ ...row, state: row.state as DirectionState });

export function createDirection(
  db: Db,
  values: Pick<Direction, 'id' | 'initiativeId' | 'name' | 'description' | 'order'>,
): Direction {
  return toDirection(db.insert(directions).values(values).returning().get());
}

export function getDirection(db: Db, id: string): Direction | undefined {
  const row = db.select().from(directions).where(eq(directions.id, id)).get();
  return row && toDirection(row);
}

export function listDirections(db: Db): Direction[] {
  return db.select().from(directions).orderBy(asc(directions.order)).all().map(toDirection);
}

/** The live directions of an initiative, for ordering. */
export function initiativeDirections(db: Db, initiativeId: string): { id: string; order: number }[] {
  return db
    .select({ id: directions.id, order: directions.order })
    .from(directions)
    .where(and(eq(directions.initiativeId, initiativeId), isNull(directions.archivedAt)))
    .all();
}

export function updateDirection(
  db: Db,
  id: string,
  values: Partial<Pick<Direction, 'name' | 'description' | 'state' | 'order' | 'archivedAt'>>,
): Direction | undefined {
  if (!hasValues(values)) return getDirection(db, id);
  const row = db.update(directions).set(values).where(eq(directions.id, id)).returning().get();
  return row && toDirection(row);
}
