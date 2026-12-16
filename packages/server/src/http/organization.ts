import { randomUUID } from 'node:crypto';
import { basename, join } from 'node:path';
import {
  CreateDirectionRequest,
  CreateFeatureRequest,
  CreateGroupRequest,
  CreateInitiativeRequest,
  CreateRepoRequest,
  CreateWorkItemRequest,
  CreateWorktreeRequest,
  MoveRequest,
  UpdateDirectionRequest,
  UpdateFeatureRequest,
  UpdateGroupRequest,
  UpdateInitiativeRequest,
} from '@iw/shared';
import { type Context, Hono } from 'hono';
import type { z } from 'zod';
import type { Db } from '../db/open.ts';
import { buildTree } from '../organization/tree.ts';
import {
  createDirection,
  getDirection,
  initiativeDirections,
  listDirections,
  updateDirection,
} from '../store/directions.ts';
import { createFeature, featuresIn, getFeature, listFeatures, updateFeature } from '../store/features.ts';
import { createGroup, getGroup, listGroups, updateGroup } from '../store/groups.ts';
import {
  createInitiative,
  getInitiative,
  getInitiativeBySlug,
  listInitiatives,
  updateInitiative,
} from '../store/initiatives.ts';
import { moveNode } from '../store/move.ts';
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
  /** Root folder for initiative working directories (`paths.initiatives`). */
  initiativesRoot: string;
  /** Called after every change, so clients refetch the tree. */
  onTreeChanged(): void;
  /** Checks a work item's PR on GitHub now (the PR poller). */
  refreshWorkItem(id: string): Promise<unknown>;
};

/** Initiatives, directions, groups, features, repos, worktrees and the tree that ties them together. */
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
        initiatives: listInitiatives(db),
        directions: listDirections(db),
        groups: listGroups(db),
        features: listFeatures(db),
        workItems: listWorkItems(db),
        sessions: listSessions(db),
      }),
    ),
  );

  api.post('/initiatives', async (c) => {
    const body = await parse(c, CreateInitiativeRequest);
    if (!body.ok) return body.response;
    const { name, description = '', cwd } = body.data;
    // "unsorted" is the folder for sessions outside any initiative.
    const taken = (slug: string) => slug === 'unsorted' || !!getInitiativeBySlug(db, slug);
    if (body.data.slug && taken(body.data.slug)) return c.json({ error: 'Slug already in use' }, 409);
    const slug = body.data.slug ?? uniqueSlug(slugify(name), taken);
    const initiative = createInitiative(db, {
      id: randomUUID(),
      slug,
      name,
      description,
      cwd: cwd ?? join(deps.initiativesRoot, slug),
      order: nextOrder(listInitiatives(db)),
    });
    return changed(c, initiative, 201);
  });

  api.patch('/initiatives/:id', async (c) => {
    const body = await parse(c, UpdateInitiativeRequest);
    if (!body.ok) return body.response;
    const initiative = updateInitiative(db, c.req.param('id'), body.data);
    return initiative ? changed(c, initiative) : c.json({ error: 'Not found' }, 404);
  });

  api.delete('/initiatives/:id', (c) => {
    const initiative = updateInitiative(db, c.req.param('id'), { archivedAt: now() });
    return initiative ? changed(c, initiative) : c.json({ error: 'Not found' }, 404);
  });

  api.post('/groups', async (c) => {
    const body = await parse(c, CreateGroupRequest);
    if (!body.ok) return body.response;
    const { initiativeId, parentGroupId = null, name } = body.data;
    const initiative = getInitiative(db, initiativeId);
    if (!initiative || initiative.archivedAt) return c.json({ error: 'Unknown or archived initiative' }, 400);
    const parent = parentGroupId ? getGroup(db, parentGroupId) : undefined;
    if (parentGroupId && (parent?.initiativeId !== initiativeId || parent.archivedAt)) {
      return c.json({ error: 'Parent must be an active group in the same initiative' }, 400);
    }
    const siblings = listGroups(db).filter((g) => g.initiativeId === initiativeId && g.parentGroupId === parentGroupId);
    const group = createGroup(db, { id: randomUUID(), initiativeId, parentGroupId, name, order: nextOrder(siblings) });
    return changed(c, group, 201);
  });

  api.patch('/groups/:id', async (c) => {
    const body = await parse(c, UpdateGroupRequest);
    if (!body.ok) return body.response;
    const group = updateGroup(db, c.req.param('id'), body.data);
    return group ? changed(c, group) : c.json({ error: 'Not found' }, 404);
  });

  api.delete('/groups/:id', (c) => {
    const group = updateGroup(db, c.req.param('id'), { archivedAt: now() });
    return group ? changed(c, group) : c.json({ error: 'Not found' }, 404);
  });

  api.post('/directions', async (c) => {
    const body = await parse(c, CreateDirectionRequest);
    if (!body.ok) return body.response;
    const { initiativeId, name, description = '' } = body.data;
    const initiative = getInitiative(db, initiativeId);
    if (!initiative || initiative.archivedAt) return c.json({ error: 'Unknown or archived initiative' }, 400);
    const order = nextOrder(initiativeDirections(db, initiativeId));
    return changed(c, createDirection(db, { id: randomUUID(), initiativeId, name, description, order }), 201);
  });

  api.patch('/directions/:id', async (c) => {
    const body = await parse(c, UpdateDirectionRequest);
    if (!body.ok) return body.response;
    const direction = updateDirection(db, c.req.param('id'), body.data);
    return direction ? changed(c, direction) : c.json({ error: 'Not found' }, 404);
  });

  // Archives the direction. Its features leave the tree with it; its sessions go to Unsorted.
  api.delete('/directions/:id', (c) => {
    const direction = updateDirection(db, c.req.param('id'), { archivedAt: now() });
    return direction ? changed(c, direction) : c.json({ error: 'Not found' }, 404);
  });

  api.post('/features', async (c) => {
    const body = await parse(c, CreateFeatureRequest);
    if (!body.ok) return body.response;
    const { initiativeId, directionId = null, name, description = '' } = body.data;
    const initiative = getInitiative(db, initiativeId);
    if (!initiative || initiative.archivedAt) return c.json({ error: 'Unknown or archived initiative' }, 400);
    if (directionId) {
      const direction = getDirection(db, directionId);
      if (direction?.initiativeId !== initiativeId || direction.archivedAt)
        return c.json({ error: 'Direction must be an active direction of the initiative' }, 400);
    }
    const order = nextOrder(featuresIn(db, initiativeId, directionId));
    return changed(
      c,
      createFeature(db, { id: randomUUID(), initiativeId, directionId, name, description, order }),
      201,
    );
  });

  api.patch('/features/:id', async (c) => {
    const body = await parse(c, UpdateFeatureRequest);
    if (!body.ok) return body.response;
    const { closed, ...values } = body.data;
    const existing = getFeature(db, c.req.param('id'));
    if (!existing) return c.json({ error: 'Not found' }, 404);
    const closedAt = closed === undefined ? existing.closedAt : closed ? (existing.closedAt ?? now()) : null;
    return changed(c, updateFeature(db, existing.id, { ...values, closedAt }));
  });

  api.delete('/features/:id', (c) => {
    const existing = getFeature(db, c.req.param('id'));
    if (!existing) return c.json({ error: 'Not found' }, 404);
    return changed(c, updateFeature(db, existing.id, { closedAt: existing.closedAt ?? now() }));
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
    const { featureId, repoId, branch, worktreeId = null, stackedOnWorkItemId = null } = body.data;
    const feature = getFeature(db, featureId);
    if (!feature || feature.closedAt) return c.json({ error: 'Unknown or closed feature' }, 400);
    if (!getRepo(db, repoId)) return c.json({ error: 'Unknown repo' }, 400);
    const worktree = worktreeId ? getWorktree(db, worktreeId) : undefined;
    if (worktreeId && worktree?.repoId !== repoId) return c.json({ error: 'Worktree must belong to the repo' }, 400);
    if (worktree?.removedAt) return c.json({ error: 'That worktree is closed' }, 400);
    if (stackedOnWorkItemId && getWorkItem(db, stackedOnWorkItemId)?.featureId !== featureId) {
      return c.json({ error: 'A work item can only stack on one in the same feature' }, 400);
    }
    const siblings = listWorkItems(db).filter((w) => w.featureId === featureId);
    if (siblings.some((w) => w.repoId === repoId && w.branch === branch)) {
      return c.json({ error: 'That branch is already in this feature' }, 409);
    }
    const workItem = createWorkItem(db, {
      id: randomUUID(),
      featureId,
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
  return slug || 'initiative';
}

function uniqueSlug(base: string, taken: (slug: string) => boolean): string {
  let slug = base;
  for (let n = 2; taken(slug); n++) slug = `${base}-${n}`;
  return slug;
}
