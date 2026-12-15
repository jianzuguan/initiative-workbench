import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Feature, Group, Initiative, Session, Tree, Worktree } from '@iw/shared';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { beforeEach, describe, expect, it } from 'vitest';
import { openDb } from '../src/db/open.ts';
import { sessions } from '../src/db/schema.ts';
import { createFakeEngine } from '../src/engines/fake.ts';
import { organizationRoutes } from '../src/http/organization.ts';
import { apiRoutes } from '../src/http/routes.ts';
import { createSession, getSession } from '../src/store/sessions.ts';
import { createWorkItem } from '../src/store/work-items.ts';
import { SupervisorRegistry } from '../src/supervisor/session-supervisor.ts';

let app: Hono;
let db: ReturnType<typeof openDb>;
let treeChanges: number;
let root: string;

beforeEach(() => {
  db = openDb(':memory:');
  treeChanges = 0;
  root = mkdtempSync(join(tmpdir(), 'iw-org-'));
  const registry = new SupervisorRegistry(db, createFakeEngine(), { onEvents: () => {}, onSession: () => {} });
  app = new Hono();
  app.route(
    '/api',
    apiRoutes({
      db,
      registry,
      health: { ok: true, version: '0', engine: 'fake', authMode: 'oauth' },
      defaultCwd: join(root, 'unsorted'),
      onSessionCreated: () => {},
    }),
  );
  app.route('/api', organizationRoutes({ db, initiativesRoot: root, onTreeChanged: () => treeChanges++ }));
});

async function call<T = unknown>(method: string, path: string, body?: unknown): Promise<{ status: number; json: T }> {
  const init: RequestInit = { method };
  if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers = { 'content-type': 'application/json' };
  }
  const response = await app.request(`/api${path}`, init);
  return { status: response.status, json: (await response.json()) as T };
}

const tree = async () => (await call<Tree>('GET', '/tree')).json;
const newInitiative = async (name: string, extra: object = {}) =>
  (await call<Initiative>('POST', '/initiatives', { name, ...extra })).json;

describe('initiatives', () => {
  it('creates with a slug and default cwd from the name, and notifies the tree', async () => {
    const { status, json } = await call<Initiative>('POST', '/initiatives', { name: 'Voice Pipeline!' });
    expect(status).toBe(201);
    expect(json).toMatchObject({ slug: 'voice-pipeline', cwd: join(root, 'voice-pipeline'), order: 0 });
    expect(treeChanges).toBe(1);
    expect((await newInitiative('Voice pipeline')).slug).toBe('voice-pipeline-2');
    expect((await newInitiative('Unsorted')).slug).toBe('unsorted-2');
  });

  it('rejects a bad body and a taken explicit slug', async () => {
    expect((await call('POST', '/initiatives', { name: '' })).status).toBe(400);
    expect((await call('POST', '/initiatives', { name: 'x', slug: 'Not A Slug' })).status).toBe(400);
    await newInitiative('a', { slug: 'taken' });
    expect((await call('POST', '/initiatives', { name: 'b', slug: 'taken' })).status).toBe(409);
    expect((await call('POST', '/initiatives', { name: 'b', slug: 'unsorted' })).status).toBe(409);
  });

  it('updates, and archives on delete so it leaves the tree', async () => {
    const created = await newInitiative('one');
    const patched = await call<Initiative>('PATCH', `/initiatives/${created.id}`, { description: 'hi' });
    expect(patched.json.description).toBe('hi');
    const archived = await call<Initiative>('DELETE', `/initiatives/${created.id}`);
    expect(archived.json.archivedAt).not.toBeNull();
    expect((await tree()).initiatives).toEqual([]);
    expect((await call('PATCH', '/initiatives/nope', { name: 'x' })).status).toBe(404);
    expect((await call('DELETE', '/initiatives/nope')).status).toBe(404);
  });
});

describe('groups', () => {
  it('nests groups in one initiative and rejects a parent from another', async () => {
    const a = await newInitiative('a');
    const b = await newInitiative('b');
    const parent = (await call<Group>('POST', '/groups', { initiativeId: a.id, name: 'parent' })).json;
    const child = await call<Group>('POST', '/groups', { initiativeId: a.id, parentGroupId: parent.id, name: 'child' });
    expect(child.status).toBe(201);
    expect((await call('POST', '/groups', { initiativeId: b.id, parentGroupId: parent.id, name: 'x' })).status).toBe(
      400,
    );
    expect((await call('POST', '/groups', { initiativeId: 'nope', name: 'x' })).status).toBe(400);
    expect((await tree()).initiatives[0]?.groups[0]?.groups[0]?.group.name).toBe('child');
  });

  it('renames and archives', async () => {
    const a = await newInitiative('a');
    const g = (await call<Group>('POST', '/groups', { initiativeId: a.id, name: 'g' })).json;
    expect((await call<Group>('PATCH', `/groups/${g.id}`, { name: 'renamed' })).json.name).toBe('renamed');
    await call('DELETE', `/groups/${g.id}`);
    expect((await tree()).initiatives[0]?.groups).toEqual([]);
  });
});

describe('features', () => {
  it('creates, overrides status, closes and reopens', async () => {
    const a = await newInitiative('a');
    const f = (await call<Feature>('POST', '/features', { initiativeId: a.id, name: 'f' })).json;
    expect((await tree()).initiatives[0]?.features[0]?.status).toBe('planned');

    await call('PATCH', `/features/${f.id}`, { statusOverride: 'in_review' });
    expect((await tree()).initiatives[0]?.features[0]?.status).toBe('in_review');
    await call('PATCH', `/features/${f.id}`, { statusOverride: null });
    expect((await tree()).initiatives[0]?.features[0]?.status).toBe('planned');

    expect((await call<Feature>('DELETE', `/features/${f.id}`)).json.closedAt).not.toBeNull();
    expect((await call<Feature>('PATCH', `/features/${f.id}`, { closed: false })).json.closedAt).toBeNull();
    expect((await call('PATCH', `/features/${f.id}`, { statusOverride: 'bogus' })).status).toBe(400);
  });

  it('derives status from work items', async () => {
    const a = await newInitiative('a');
    const f = (await call<Feature>('POST', '/features', { initiativeId: a.id, name: 'f' })).json;
    db.run(`insert into repos (id, path, default_branch, label) values ('r', '/r', 'main', 'r')`);
    createWorkItem(db, { id: 'w', featureId: f.id, repoId: 'r', branch: 'b', prState: 'approved' });
    expect((await tree()).initiatives[0]?.features[0]?.status).toBe('pr_ready');
  });
});

describe('sessions in the tree', () => {
  it('keeps sessions without an initiative in Unsorted', async () => {
    const created = await call<Session>('POST', '/sessions', { title: 'loose' });
    expect(created.json).toMatchObject({ initiativeId: null, cwd: join(root, 'unsorted') });
    expect((await tree()).unsorted.sessions.map((s) => s.title)).toEqual(['loose']);
  });

  it('places a new session and runs it in the initiative folder', async () => {
    const a = await newInitiative('a');
    const g = (await call<Group>('POST', '/groups', { initiativeId: a.id, name: 'g' })).json;
    const created = await call<Session>('POST', '/sessions', { title: 's', groupId: g.id });
    expect(created.status).toBe(201);
    expect(created.json).toMatchObject({ initiativeId: a.id, groupId: g.id, cwd: join(root, 'a') });
    expect((await tree()).initiatives[0]?.groups[0]?.counts.idle).toBe(1);
  });

  it('rejects a placement that does not match', async () => {
    const a = await newInitiative('a');
    const b = await newInitiative('b');
    const f = (await call<Feature>('POST', '/features', { initiativeId: a.id, name: 'f' })).json;
    expect((await call('POST', '/sessions', { title: 's', initiativeId: b.id, featureId: f.id })).status).toBe(400);
    expect((await call('POST', '/sessions', { title: 's', initiativeId: 'nope' })).status).toBe(400);
  });
});

describe('move', () => {
  it('reorders initiatives', async () => {
    const a = await newInitiative('a');
    await newInitiative('b');
    await newInitiative('c');
    expect((await call('POST', '/move', { kind: 'initiative', id: a.id, index: 2 })).status).toBe(200);
    expect((await tree()).initiatives.map((i) => i.initiative.name)).toEqual(['b', 'c', 'a']);
  });

  it('moves a group under another group and back to the top, but never inside itself', async () => {
    const a = await newInitiative('a');
    const g1 = (await call<Group>('POST', '/groups', { initiativeId: a.id, name: 'g1' })).json;
    const g2 = (await call<Group>('POST', '/groups', { initiativeId: a.id, name: 'g2' })).json;
    await call('POST', '/move', { kind: 'group', id: g2.id, parentId: g1.id, index: 0 });
    expect((await tree()).initiatives[0]?.groups[0]?.groups.map((g) => g.group.name)).toEqual(['g2']);

    const cycle = await call('POST', '/move', { kind: 'group', id: g1.id, parentId: g2.id, index: 0 });
    expect(cycle.status).toBe(400);

    await call('POST', '/move', { kind: 'group', id: g2.id, parentId: a.id, index: 0 });
    expect((await tree()).initiatives[0]?.groups.map((g) => g.group.name)).toEqual(['g2', 'g1']);
  });

  it('moves an Unsorted session into a feature and back', async () => {
    const a = await newInitiative('a');
    const f = (await call<Feature>('POST', '/features', { initiativeId: a.id, name: 'f' })).json;
    const s = (await call<Session>('POST', '/sessions', { title: 's' })).json;
    await call('POST', '/move', { kind: 'session', id: s.id, parentId: f.id, index: 0 });
    expect((await tree()).initiatives[0]?.features[0]?.sessions.map((x) => x.id)).toEqual([s.id]);
    await call('POST', '/move', { kind: 'session', id: s.id, parentId: null, index: 0 });
    expect((await tree()).unsorted.sessions.map((x) => x.id)).toEqual([s.id]);
  });

  it('reorders sessions among their siblings', async () => {
    for (const id of ['x', 'y', 'z']) createSession(db, { id, engine: 'fake', title: id, cwd: '/' });
    await call('POST', '/move', { kind: 'session', id: 'z', index: 0 });
    await call('POST', '/move', { kind: 'session', id: 'x', index: 2 });
    expect((await tree()).unsorted.sessions.map((s) => s.id)).toEqual(['z', 'y', 'x']);
  });

  it('keeps features in their initiative and 404s unknown ids', async () => {
    const a = await newInitiative('a');
    const b = await newInitiative('b');
    const f = (await call<Feature>('POST', '/features', { initiativeId: a.id, name: 'f' })).json;
    expect((await call('POST', '/move', { kind: 'feature', id: f.id, parentId: b.id, index: 0 })).status).toBe(400);
    expect((await call('POST', '/move', { kind: 'feature', id: f.id, index: 0 })).status).toBe(200);
    expect((await call('POST', '/move', { kind: 'group', id: 'nope', index: 0 })).status).toBe(404);
    expect((await call('POST', '/move', { kind: 'session', id: 'x', index: -1 })).status).toBe(400);
  });
});

describe('repos and worktrees', () => {
  it('registers a repo and an existing worktree, refusing duplicates', async () => {
    const repo = await call<{ id: string; label: string }>('POST', '/repos', { path: '/src/app' });
    expect(repo.status).toBe(201);
    expect(repo.json.label).toBe('app');
    expect((await call('POST', '/repos', { path: '/src/app' })).status).toBe(409);
    expect((await call('POST', '/repos', { path: 'relative' })).status).toBe(400);

    const body = { repoId: repo.json.id, path: '/src/app-wt', branch: 'feat' };
    const wt = await call<Worktree>('POST', '/worktrees', body);
    expect(wt.json).toMatchObject({ label: 'feat', createdByApp: false, removedAt: null });
    expect((await call('POST', '/worktrees', body)).status).toBe(409);
    expect((await call('POST', '/worktrees', { ...body, repoId: 'nope', path: '/other' })).status).toBe(400);
  });

  it('links and unlinks a worktree to a session', async () => {
    const repo = (await call<{ id: string }>('POST', '/repos', { path: '/src/app' })).json;
    const wt = (await call<Worktree>('POST', '/worktrees', { repoId: repo.id, path: '/src/wt', branch: 'b' })).json;
    const s = (await call<Session>('POST', '/sessions', { title: 's' })).json;

    const linked = await call<Worktree[]>('POST', `/sessions/${s.id}/worktrees/${wt.id}`);
    expect(linked.json.map((w) => w.id)).toEqual([wt.id]);
    await call('POST', `/sessions/${s.id}/worktrees/${wt.id}`);
    expect((await call<Worktree[]>('GET', `/sessions/${s.id}/worktrees`)).json).toHaveLength(1);

    expect((await call<Worktree[]>('DELETE', `/sessions/${s.id}/worktrees/${wt.id}`)).json).toEqual([]);
    expect((await call('DELETE', `/sessions/${s.id}/worktrees/${wt.id}`)).status).toBe(404);
    expect((await call('POST', `/sessions/nope/worktrees/${wt.id}`)).status).toBe(404);
  });
});

describe('review fixes', () => {
  it('treats an empty PATCH as a no-op that returns the row, and still 404s unknown ids', async () => {
    const a = await newInitiative('a');
    const g = (await call<Group>('POST', '/groups', { initiativeId: a.id, name: 'g' })).json;
    expect(await call('PATCH', `/initiatives/${a.id}`, {})).toMatchObject({ status: 200, json: { id: a.id } });
    expect(await call('PATCH', `/groups/${g.id}`, {})).toMatchObject({ status: 200, json: { name: 'g' } });
    expect((await call('PATCH', '/groups/nope', {})).status).toBe(404);
    expect((await call('PATCH', '/initiatives/nope', {})).status).toBe(404);
  });

  it('refuses to put anything into an archived initiative or group', async () => {
    const a = await newInitiative('a');
    const g = (await call<Group>('POST', '/groups', { initiativeId: a.id, name: 'g' })).json;
    const s = (await call<Session>('POST', '/sessions', { title: 's' })).json;
    await call('DELETE', `/groups/${g.id}`);
    expect((await call('POST', '/sessions', { title: 's', groupId: g.id })).status).toBe(400);
    expect((await call('POST', '/groups', { initiativeId: a.id, parentGroupId: g.id, name: 'child' })).status).toBe(
      400,
    );
    expect((await call('POST', '/move', { kind: 'session', id: s.id, parentId: g.id, index: 0 })).status).toBe(400);
    await call('DELETE', `/initiatives/${a.id}`);
    expect((await call('POST', '/sessions', { title: 's', initiativeId: a.id })).status).toBe(400);
    expect((await call('POST', '/groups', { initiativeId: a.id, name: 'g2' })).status).toBe(400);
    expect((await call('POST', '/features', { initiativeId: a.id, name: 'f' })).status).toBe(400);
  });

  it('appends new sessions after their siblings', async () => {
    const a = await newInitiative('a');
    for (const title of ['one', 'two', 'three']) await call('POST', '/sessions', { title, initiativeId: a.id });
    expect((await tree()).initiatives[0]?.sessions.map((s) => s.title)).toEqual(['one', 'two', 'three']);
    expect((await tree()).initiatives[0]?.sessions.map((s) => s.order)).toEqual([0, 1, 2]);
  });

  it('drops the work item when a session leaves its feature', async () => {
    const a = await newInitiative('a');
    const f = (await call<Feature>('POST', '/features', { initiativeId: a.id, name: 'f' })).json;
    db.run(`insert into repos (id, path, default_branch, label) values ('r', '/r', 'main', 'r')`);
    createWorkItem(db, { id: 'w', featureId: f.id, repoId: 'r', branch: 'b' });
    const s = (await call<Session>('POST', '/sessions', { title: 's', featureId: f.id })).json;
    db.update(sessions).set({ workItemId: 'w' }).where(eq(sessions.id, s.id)).run();
    await call('POST', '/move', { kind: 'session', id: s.id, parentId: f.id, index: 0 });
    expect(getSession(db, s.id)?.workItemId).toBe('w');
    await call('POST', '/move', { kind: 'session', id: s.id, parentId: a.id, index: 0 });
    expect(getSession(db, s.id)).toMatchObject({ featureId: null, workItemId: null });
  });

  it('requires an absolute initiative folder', async () => {
    expect((await call('POST', '/initiatives', { name: 'x', cwd: 'relative/dir' })).status).toBe(400);
    const a = await newInitiative('a');
    expect((await call('PATCH', `/initiatives/${a.id}`, { cwd: 'foo' })).status).toBe(400);
  });
});
