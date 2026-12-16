import type { PromptTemplate, UpdatePromptTemplateRequest } from '@iw/shared';
import { asc, eq } from 'drizzle-orm';
import type { Db } from '../db/open.ts';
import { promptTemplates } from '../db/schema.ts';

export function listTemplates(db: Db): PromptTemplate[] {
  return db.select().from(promptTemplates).orderBy(asc(promptTemplates.position), asc(promptTemplates.id)).all();
}

/** Adds a template after the others. */
export function createTemplate(db: Db, values: { id: string; label: string; text: string }): PromptTemplate {
  const last = listTemplates(db).at(-1)?.position ?? 0;
  return db
    .insert(promptTemplates)
    .values({ ...values, position: last + 1 })
    .returning()
    .get();
}

/** Changes a template's label or text; undefined if there is no such template. */
export function updateTemplate(db: Db, id: string, change: UpdatePromptTemplateRequest): PromptTemplate | undefined {
  const values = Object.fromEntries(Object.entries(change).filter(([, v]) => v !== undefined));
  if (!Object.keys(values).length) return db.select().from(promptTemplates).where(eq(promptTemplates.id, id)).get();
  return db.update(promptTemplates).set(values).where(eq(promptTemplates.id, id)).returning().get();
}

/** Removes a template; false if there was none. */
export function removeTemplate(db: Db, id: string): boolean {
  return db.delete(promptTemplates).where(eq(promptTemplates.id, id)).run().changes > 0;
}
