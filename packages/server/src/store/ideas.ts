import type { Idea, IdeaState } from '@iw/shared';
import { desc, eq } from 'drizzle-orm';
import type { Db } from '../db/open.ts';
import { ideas } from '../db/schema.ts';

type Row = typeof ideas.$inferSelect;

const toIdea = (row: Row): Idea => ({
  ...row,
  source: row.source as Idea['source'],
  state: row.state as IdeaState,
});

export function createIdea(db: Db, values: Pick<Idea, 'id' | 'text' | 'rawTranscript' | 'source'>): Idea {
  return toIdea(db.insert(ideas).values(values).returning().get());
}

export function getIdea(db: Db, id: string): Idea | undefined {
  const row = db.select().from(ideas).where(eq(ideas.id, id)).get();
  return row && toIdea(row);
}

/** Every idea, newest first. */
export function listIdeas(db: Db): Idea[] {
  return db.select().from(ideas).orderBy(desc(ideas.createdAt), desc(ideas.id)).all().map(toIdea);
}

/**
 * Edits an idea's text and/or moves it to another state. Leaving `new` records when it was
 * reviewed; going back to `new` clears that. Returns undefined for an unknown id.
 */
export function updateIdea(
  db: Db,
  id: string,
  change: { text?: string; state?: IdeaState },
  now: string,
): Idea | undefined {
  if (change.text === undefined && change.state === undefined) return getIdea(db, id);
  const reviewed = change.state === undefined ? {} : { reviewedAt: change.state === 'new' ? null : now };
  const row = db
    .update(ideas)
    .set({ ...change, ...reviewed })
    .where(eq(ideas.id, id))
    .returning()
    .get();
  return row && toIdea(row);
}
