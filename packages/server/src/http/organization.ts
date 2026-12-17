import { randomUUID } from 'node:crypto';
import { basename, join } from 'node:path';
import {
  CreateNodeRequest,
  CreateRepoRequest,
  CreateWorkItemRequest,
  CreateWorktreeRequest,
  MoveRequest,
  UpdateNodeRequest,
} from '@iw/shared';
import { type Context, Hono } from 'hono';
import type { z } from 'zod';
import type { Db } from '../db/open.ts';
import { buildTree } from '../organization/tree.ts';
import { moveNode } from '../store/move.ts';
import { childNodes, createNode, findParent, getNode, isArchived, listNodes, updateNode } from '../store/nodes.ts';
import {
  createRepo,
  createWorktree,
  getRepo,
  getRepoByPath,
  getWorktree,
  getWorktreeByPath,
  listRepos,
} from '../store/repos.ts';
import { linkWorktree, listSessionWorktrees, unlinkWorktree } from '../store/session-worktrees.ts';
import { getSession, listSessions, nextOrder } from '../store/sessions.ts';
import { createWorkItem, deleteWorkItem, getWorkItem, listWorkItems } from '../store/work-items.ts';
import { reopenRegisteredWorktree } from '../store/worktree-close.ts';

export type OrganizationDeps = {
  db: Db;
  /** Root folder for the working folders of top-level nodes (`paths.initiatives`). */
  initiativesRoot: string;
  /** Called after every change, so clients refetch the tree. */
  onTreeChanged(): void;
  /** Checks a work item's PR on GitHub now (the PR poller). */
  refreshWorkItem(id: string): Promise<unknown>;
};

/** Nodes, repos, worktrees, git branches and the tree that ties them together. */
export function organizationRoutes(deps: OrganizationDeps): Hono {
  const { db } = deps;
  const api = new Hono();
  const now = () => new Date().toISOString();
  const changed = <T>(c: Context, body: T, status: 200 | 201 = 200) => {
    deps.onTreeChanged();
    return c.json(body, status);
  };

  api.get('/tree', (c) =>
    c.json(
      buildTree({
        nodes: listNodes(db),
        workItems: listWorkItems(db),
        sessions: listSessions(db),
      }),
    ),
  );

  // A top-level node gets its own working folder, named after it; nodes below use their ancestor's.
  api.post('/nodes', async (c) => {
    const body = await parse(c, CreateNodeRequest);
    if (!body.ok) return body.response;
    const { name, parentId = null } = body.data;
    if (parentId && !findParent(db, parentId)) return c.json({ error: 'Unknown parent' }, 400);
    if (isArchived(db, parentId)) return c.json({ error: 'That place is archived' }, 400);
    let cwd: string | null = null;
    if (!parentId) {
      const used = new Set(listNodes(db).map((n) => n.cwd));
      // "unsorted" is the folder for sessions outside any node.
      const taken = (slug: string) => slug === 'unsorted' || used.has(join(deps.initiativesRoot, slug));
      cwd = join(deps.initiativesRoot, uniqueSlug(slugify(name), taken));
    }
    const order = nextOrder(childNodes(db, parentId));
    return changed(c, createNode(db, { id: randomUUID(), parentId, name, cwd, order }), 201);
  });

  api.patch('/nodes/:id', async (c) => {
    const body = await parse(c, UpdateNodeRequest);
    if (!body.ok) return body.response;
    const node = updateNode(db, c.req.param('id'), body.data);
    return node ? changed(c, node) : c.json({ error: 'Not found' }, 404);
  });

  // Archives the node: it leaves the tree with everything under it; sessions below go to Unsorted.
  api.delete('/nodes/:id', (c) => {
    const node = updateNode(db, c.req.param('id'), { archivedAt: now() });
    return node ? changed(c, node) : c.json({ error: 'Not found' }, 404);
  });

  api.post('/move', async (c) => {
    const body = await parse(c, MoveRequest);
    if (!body.ok) return body.response;
    const result = moveNode(db, body.data);
    return result.ok ? changed(c, { moved: true }) : c.json({ error: result.error }, result.status);
  });

  api.get('/repos', (c) => c.json(listRepos(db)));

  api.post('/repos', async (c) => {
    const body = await parse(c, CreateRepoRequest);
    if (!body.ok) return body.response;
    const { path, remoteUrl = null, defaultBranch, label = basename(path) } = body.data;
    if (getRepoByPath(db, path)) return c.json({ error: 'Repo already registered' }, 409);
    return changed(c, createRepo(db, { id: randomUUID(), path, remoteUrl, defaultBranch, label }), 201);
  });

  // Registers a worktree that already exists (the app makes its own with POST /work-items/:id/worktree).
  api.post('/worktrees', async (c) => {
    const body = await parse(c, CreateWorktreeRequest);
    if (!body.ok) return body.response;
    const { repoId, path, branch, label = branch } = body.data;
    if (!getRepo(db, repoId)) return c.json({ error: 'Unknown repo' }, 400);
    const before = getWorktreeByPath(db, path);
    if (before && !before.removedAt) return c.json({ error: 'Worktree already registered' }, 409);
    // A closed one at that path is opened again (paths are unique), as a registered worktree.
    const worktree = before
      ? reopenRegisteredWorktree(db, before.id, { repoId, branch, label })
      : createWorktree(db, { id: randomUUID(), repoId, path, branch, label, createdByApp: false });
    return changed(c, worktree, 201);
  });

  api.post('/work-items', async (c) => {
    const body = await parse(c, CreateWorkItemRequest);
    if (!body.ok) return body.response;
    const { nodeId, repoId, branch, worktreeId = null, stackedOnWorkItemId = null } = body.data;
    const node = getNode(db, nodeId);
    if (!node || node.archivedAt) return c.json({ error: 'Unknown or archived node' }, 400);
    if (!getRepo(db, repoId)) return c.json({ error: 'Unknown repo' }, 400);
    const worktree = worktreeId ? getWorktree(db, worktreeId) : undefined;
    if (worktreeId && worktree?.repoId !== repoId) return c.json({ error: 'Worktree must belong to the repo' }, 400);
    if (worktree?.removedAt) return c.json({ error: 'That worktree is closed' }, 400);
    if (stackedOnWorkItemId && getWorkItem(db, stackedOnWorkItemId)?.nodeId !== nodeId) {
      return c.json({ error: 'A branch can only stack on one on the same node' }, 400);
    }
    const siblings = listWorkItems(db).filter((w) => w.nodeId === nodeId);
    if (siblings.some((w) => w.repoId === repoId && w.branch === branch)) {
      return c.json({ error: 'That branch is already on this node' }, 409);
    }
    const workItem = createWorkItem(db, {
      id: randomUUID(),
      nodeId,
      repoId,
      branch,
      worktreeId,
      stackedOnWorkItemId,
      order: nextOrder(siblings),
    });
    // Look the PR up straight away; the answer arrives as a tree change.
    deps.refreshWorkItem(workItem.id).catch(() => {});
    return changed(c, workItem, 201);
  });

  api.post('/work-items/:id/refresh', async (c) => {
    const id = c.req.param('id');
    if (!getWorkItem(db, id)) return c.json({ error: 'Not found' }, 404);
    await deps.refreshWorkItem(id);
    return c.json(getWorkItem(db, id));
  });

  api.delete('/work-items/:id', (c) =>
    deleteWorkItem(db, c.req.param('id')) ? changed(c, { deleted: true }) : c.json({ error: 'Not found' }, 404),
  );

  api.get('/sessions/:id/worktrees', (c) => c.json(listSessionWorktrees(db, c.req.param('id'))));

  api.post('/sessions/:id/worktrees/:worktreeId', (c) => {
    const { id, worktreeId } = c.req.param();
    const worktree = getWorktree(db, worktreeId);
    if (!getSession(db, id) || !worktree) return c.json({ error: 'Not found' }, 404);
    if (worktree.removedAt) return c.json({ error: 'That worktree is closed' }, 400);
    linkWorktree(db, id, worktreeId);
    return changed(c, listSessionWorktrees(db, id));
  });

  api.delete('/sessions/:id/worktrees/:worktreeId', (c) => {
    const { id, worktreeId } = c.req.param();
    if (!unlinkWorktree(db, id, worktreeId)) return c.json({ error: 'Not found' }, 404);
    return changed(c, listSessionWorktrees(db, id));
  });

  return api;
}

type Parsed<T> = { ok: true; data: T } | { ok: false; response: Response };

async function parse<S extends z.ZodType>(c: Context, schema: S): Promise<Parsed<z.infer<S>>> {
  const parsed = schema.safeParse(await c.req.json().catch(() => undefined));
  return parsed.success
    ? { ok: true, data: parsed.data }
    : { ok: false, response: c.json({ error: parsed.error.message }, 400) };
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
