import type { Node } from '@iw/shared';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import type { Db } from '../db/open.ts';
import { nodes } from '../db/schema.ts';
import { hasValues } from './has-values.ts';

/** Makes a node, last among its siblings unless `order` says otherwise. */
export function createNode(
  db: Db,
  values: Pick<Node, 'id' | 'name'> & Partial<Pick<Node, 'parentId' | 'order' | 'cwd'>>,
): Node {
  const order = values.order ?? nextOrder(childNodes(db, values.parentId ?? null));
  return db
    .insert(nodes)
    .values({ ...values, order })
    .returning()
    .get();
}

export function getNode(db: Db, id: string): Node | undefined {
  return db.select().from(nodes).where(eq(nodes.id, id)).get();
}

export function listNodes(db: Db): Node[] {
  return db.select().from(nodes).orderBy(asc(nodes.order)).all();
}

export function updateNode(
  db: Db,
  id: string,
  values: Partial<Pick<Node, 'name' | 'cwd' | 'parentId' | 'order' | 'archivedAt'>>,
): Node | undefined {
  if (!hasValues(values)) return getNode(db, id);
  return db.update(nodes).set(values).where(eq(nodes.id, id)).returning().get();
}

/** The live nodes directly under `parentId` (null: the top level). */
export function childNodes(db: Db, parentId: string | null): { id: string; order: number }[] {
  return db
    .select({ id: nodes.id, order: nodes.order })
    .from(nodes)
    .where(and(parentId ? eq(nodes.parentId, parentId) : isNull(nodes.parentId), isNull(nodes.archivedAt)))
    .orderBy(asc(nodes.order))
    .all();
}

/** Order for a new last child among the given siblings. */
export const nextOrder = (rows: { order: number }[]) => Math.max(-1, ...rows.map((r) => r.order)) + 1;

/** `id` and everything above it, nearest first. Stops at a missing id or a loop. */
export function ancestry(db: Db, id: string | null): Node[] {
  const chain: Node[] = [];
  const seen = new Set<string>();
  for (let next = id; next && !seen.has(next); ) {
    seen.add(next);
    const node = getNode(db, next);
    if (!node) break;
    chain.push(node);
    next = node.parentId;
  }
  return chain;
}

/** Whether `candidate` is `ancestor` or sits somewhere below it. */
export function isWithin(db: Db, candidate: string | null, ancestor: string): boolean {
  return ancestry(db, candidate).some((node) => node.id === ancestor);
}

/** Whether anything from `id` up is archived, so new things can't be put there. */
export function isArchived(db: Db, id: string | null): boolean {
  return ancestry(db, id).some((node) => node.archivedAt);
}

/** A node and everything below it, parents first, archived ones too. */
export function subtree(db: Db, id: string): Node[] {
  const root = getNode(db, id);
  if (!root) return [];
  const all = [root];
  // Iterating while appending visits the children as they are found, level by level.
  for (const node of all) all.push(...db.select().from(nodes).where(eq(nodes.parentId, node.id)).all());
  return all;
}

/**
 * Archives a node with everything below it that is still live. They all get the same time, which is how restoring
 * finds them. Returns the ids changed.
 */
export function archiveSubtree(db: Db, id: string, archivedAt: string): string[] {
  const ids = subtree(db, id)
    .filter((node) => !node.archivedAt)
    .map((node) => node.id);
  db.update(nodes).set({ archivedAt }).where(inArray(nodes.id, ids)).run();
  return ids;
}

/**
 * Archives exactly these nodes. A live node under one of them that isn't in the list is kept: it moves up to the
 * nearest place that stays.
 */
export function archiveOnly(db: Db, ids: string[], archivedAt: string): void {
  const leaving = new Set(ids);
  db.transaction(() => {
    for (const id of ids) {
      const home = ancestry(db, id).find((node) => !leaving.has(node.id))?.id ?? null;
      for (const child of childNodes(db, id)) {
        if (!leaving.has(child.id))
          updateNode(db, child.id, { parentId: home, order: nextOrder(childNodes(db, home)) });
      }
    }
    db.update(nodes).set({ archivedAt }).where(inArray(nodes.id, ids)).run();
  });
}

/**
 * Restores what one archive took away: the node and what was archived with it, not what was archived on its own
 * before. It goes last in its place, since its old position may have been taken meanwhile. Returns the ids changed.
 */
export function restoreSubtree(db: Db, id: string): string[] {
  const [root, ...below] = subtree(db, id);
  if (!root?.archivedAt) return [];
  const ids = [root, ...below].filter((node) => node.archivedAt === root.archivedAt).map((node) => node.id);
  db.transaction(() => {
    updateNode(db, root.id, { order: nextOrder(childNodes(db, root.parentId)) });
    db.update(nodes).set({ archivedAt: null }).where(inArray(nodes.id, ids)).run();
  });
  return ids;
}
