import { join } from 'node:path';
import type { Node, Session } from '@iw/shared';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { Db } from '../db/open.ts';
import { nodes } from '../db/schema.ts';
import { hasValues } from './has-values.ts';
import { createSession, getSession } from './sessions.ts';

export function createNode(db: Db, values: Pick<Node, 'id' | 'parentId' | 'name' | 'order' | 'cwd'>): Node {
  return db.insert(nodes).values(values).returning().get();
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
  values: Partial<Pick<Node, 'name' | 'cwd' | 'terminalId' | 'parentId' | 'order' | 'archivedAt'>>,
): Node | undefined {
  if (!hasValues(values)) return getNode(db, id);
  return db.update(nodes).set(values).where(eq(nodes.id, id)).returning().get();
}

/** The live terminal a node was turned into, if it was. */
export function nodeTerminal(db: Db, node: Node): Session | undefined {
  const session = node.terminalId ? getSession(db, node.terminalId) : undefined;
  return session?.archivedAt ? undefined : session;
}

/**
 * Turns a node into a terminal: a new terminal session, which the tree draws as the node itself. The node's row stays,
 * so its name, place, folder, git branches and children are untouched.
 */
export function turnIntoTerminal(db: Db, node: Node, terminal: { id: string; cwd: string }): Session {
  return db.transaction(() => {
    const values = { ...terminal, engine: 'shell', kind: 'terminal' as const, title: node.name, parentId: node.id };
    const session = createSession(db, values);
    updateNode(db, node.id, { terminalId: session.id });
    return session;
  });
}

/** The live nodes directly under `parentId` (null: the top level). */
export function childNodes(db: Db, parentId: string | null): { id: string; order: number }[] {
  return db
    .select({ id: nodes.id, order: nodes.order })
    .from(nodes)
    .where(and(parentId ? eq(nodes.parentId, parentId) : isNull(nodes.parentId), isNull(nodes.archivedAt)))
    .all();
}

/** What an id in a `parentId` names: a node, a session, or nothing. */
export type Parent = { kind: 'node'; node: Node } | { kind: 'session'; session: Session };

export function findParent(db: Db, id: string): Parent | undefined {
  const node = getNode(db, id);
  if (node) return { kind: 'node', node };
  const session = getSession(db, id);
  return session && { kind: 'session', session };
}

const parentOf = (parent: Parent) => (parent.kind === 'node' ? parent.node.parentId : parent.session.parentId);

/** `id` and everything above it, nearest first. Stops at a missing id or a loop. */
export function ancestry(db: Db, id: string | null): Parent[] {
  const chain: Parent[] = [];
  const seen = new Set<string>();
  for (let next = id; next && !seen.has(next); ) {
    seen.add(next);
    const parent = findParent(db, next);
    if (!parent) break;
    chain.push(parent);
    next = parentOf(parent);
  }
  return chain;
}

/** Whether `candidate` is `ancestor` or sits somewhere below it. */
export function isWithin(db: Db, candidate: string | null, ancestor: string): boolean {
  return ancestry(db, candidate).some((p) => (p.kind === 'node' ? p.node.id : p.session.id) === ancestor);
}

/**
 * The working folder for something new under `parentId`: the nearest node with its own folder, or the session it
 * sits under (a chat or terminal under a chat shares its folder). Undefined: no ancestor has one.
 */
export function folderUnder(db: Db, parentId: string | null): string | undefined {
  for (const parent of ancestry(db, parentId)) {
    if (parent.kind === 'session') return parent.session.cwd;
    if (parent.node.cwd) return parent.node.cwd;
  }
  return undefined;
}

/**
 * The working folder for a new chat or terminal under `parentId`, as `folderUnder`. When nothing above has one yet,
 * the top-level node above it gets its own now, under `root` and named after it ("Voice pipeline" →
 * `<root>/voice-pipeline`). Doing it here rather than when the node is made means the folder takes the node's real
 * name, not its placeholder. Undefined: `parentId` is null or under no node.
 */
export function folderFor(db: Db, parentId: string | null, root: string): string | undefined {
  const found = folderUnder(db, parentId);
  if (found) return found;
  const top = ancestry(db, parentId).at(-1);
  if (top?.kind !== 'node') return undefined;
  const used = new Set(listNodes(db).map((n) => n.cwd));
  // "unsorted" is the folder for sessions under no node.
  const taken = (slug: string) => slug === 'unsorted' || used.has(join(root, slug));
  const cwd = join(root, uniqueSlug(slugify(top.node.name), taken));
  updateNode(db, top.node.id, { cwd });
  return cwd;
}

/** Whether anything from `parentId` up is archived, so new things can't be put there. */
export function isArchived(db: Db, parentId: string | null): boolean {
  return ancestry(db, parentId).some((p) => (p.kind === 'node' ? p.node.archivedAt : p.session.archivedAt));
}

/** "My Big Idea!" → "my-big-idea". */
export function slugify(name: string): string {
  const slug = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '');
  return slug || 'node';
}

function uniqueSlug(base: string, taken: (slug: string) => boolean): string {
  let slug = base;
  for (let n = 2; taken(slug); n++) slug = `${base}-${n}`;
  return slug;
}
