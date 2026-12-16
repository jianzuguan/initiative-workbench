import type { VocabularyTerm } from '@iw/shared';
import { asc, eq } from 'drizzle-orm';
import type { Db } from '../db/open.ts';
import { vocabularyTerms } from '../db/schema.ts';

export function listVocabulary(db: Db): VocabularyTerm[] {
  return db.select().from(vocabularyTerms).orderBy(asc(vocabularyTerms.term)).all();
}

/** Adds a term; undefined if it is already there (in any letter case). */
export function addVocabularyTerm(db: Db, values: VocabularyTerm): VocabularyTerm | undefined {
  const taken = listVocabulary(db).some((t) => t.term.toLowerCase() === values.term.toLowerCase());
  return taken ? undefined : db.insert(vocabularyTerms).values(values).returning().get();
}

/** Removes a term; false if there was none. */
export function removeVocabularyTerm(db: Db, id: string): boolean {
  return db.delete(vocabularyTerms).where(eq(vocabularyTerms.id, id)).run().changes > 0;
}
