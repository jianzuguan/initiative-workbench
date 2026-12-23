import { join } from 'node:path';
import type { Db } from '../db/open.ts';
import { ancestry, listNodes, updateNode } from './nodes.ts';
import { getSession } from './sessions.ts';

/**
 * The working folder for something new under `parentId`: that of the nearest node with its own folder or holding a
 * chat, whose folder is shared. A terminal's folder counts only when nothing above has one, since it is just where
 * that shell started. Undefined: no ancestor has one.
 */
export function folderUnder(db: Db, parentId: string | null): string | undefined {
  const above = ancestry(db, parentId).map((node) => ({ node, session: getSession(db, node.id) }));
  for (const { node, session } of above) {
    if (node.cwd) return node.cwd;
    if (session?.view === 'chat') return session.cwd;
  }
  return above.find(({ session }) => session)?.session?.cwd;
}

/**
 * The working folder for a new chat under `parentId`, as `folderUnder`. When nothing above has one yet, the top-level
 * node above it gets its own now, under `root` and named after it ("Voice pipeline" → `<root>/voice-pipeline`). Doing
 * it here rather than when the node is made means the folder takes the node's real name, not its placeholder.
 * Undefined: there is no node above.
 */
export function folderFor(db: Db, parentId: string | null, root: string): string | undefined {
  const found = folderUnder(db, parentId);
  if (found) return found;
  const top = ancestry(db, parentId).at(-1);
  if (!top) return undefined;
  const used = new Set(listNodes(db).map((n) => n.cwd));
  // "unsorted" is the folder for chats started at the top level.
  const taken = (slug: string) => slug === 'unsorted' || used.has(join(root, slug));
  const cwd = join(root, uniqueSlug(slugify(top.name), taken));
  updateNode(db, top.id, { cwd });
  return cwd;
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
