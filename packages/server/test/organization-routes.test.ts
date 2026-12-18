import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Feature, Group, Initiative, Session, Tree, Worktree } from '@iw/shared';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { beforeEach, describe, expect, it } from 'vitest';
import { openDb } from '../src/db/open.ts';
import { sessions, worktrees } from '../src/db/schema.ts';
import { createFakeEngine } from '../src/engines/fake.ts';
import { organizationRoutes, slugify } from '../src/http/organization.ts';
import { apiRoutes } from '../src/http/routes.ts';
import { createSession, getSession } from '../src/store/sessions.ts';
import { createWorkItem } from '../src/store/work-items.ts';
import { SupervisorRegistry } from '../src/supervisor/session-supervisor.ts';

let app: Hono;
let db: ReturnType<typeof openDb>;
let treeChanges: number;
let root: string;
let refreshed: string[];

beforeEach(() => {
  db = openDb(':memory:');
  treeChanges = 0;
  refreshed = [];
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
      home: '/tmp/iw-home',
      onSessionCreated: () => {},
      fork: async (id) => `${id}-fork`,
      killTerminal: () => {},
      git: async () => '',
    }),
  );
  app.route(
    '/api',
    organizationRoutes({
      db,
      initiativesRoot: root,
      onTreeChanged: () => treeChanges++,
      refreshWorkItem: async (id) => {
        refreshed.push(id);
      },
    }),
  );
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

  it('starts a terminal at home even inside an initiative, but still places it there', async () => {
    const a = await newInitiative('a');
    const created = await call<Session>('POST', '/sessions', { title: 't', kind: 'terminal', initiativeId: a.id });
    expect(created.json).toMatchObject({ initiativeId: a.id, cwd: '/tmp/iw-home' });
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

describe('error responses', () => {
  const error = (message: string, status: number) => ({ status, json: { error: message } });

  it('explains every refusal and leaves the tree alone', async () => {
    const a = await newInitiative('a', { slug: 'taken' });
    const b = await newInitiative('b');
    const g = (await call<Group>('POST', '/groups', { initiativeId: a.id, name: 'g' })).json;
    const before = treeChanges;
    expect(await call('POST', '/initiatives', { name: 'x', slug: 'taken' })).toEqual(error('Slug already in use', 409));
    expect(await call('PATCH', '/initiatives/nope', { name: 'x' })).toEqual(error('Not found', 404));
    expect(await call('DELETE', '/initiatives/nope')).toEqual(error('Not found', 404));
    expect(await call('POST', '/groups', { initiativeId: 'nope', name: 'x' })).toEqual(
      error('Unknown or archived initiative', 400),
    );
    expect(await call('POST', '/groups', { initiativeId: b.id, parentGroupId: g.id, name: 'x' })).toEqual(
      error('Parent must be an active group in the same initiative', 400),
    );
    expect(await call('POST', '/groups', { initiativeId: a.id, parentGroupId: 'nope', name: 'x' })).toEqual(
      error('Parent must be an active group in the same initiative', 400),
    );
    expect(await call('PATCH', '/groups/nope', { name: 'x' })).toEqual(error('Not found', 404));
    expect(await call('DELETE', '/groups/nope')).toEqual(error('Not found', 404));
    expect(await call('POST', '/features', { initiativeId: 'nope', name: 'f' })).toEqual(
      error('Unknown or archived initiative', 400),
    );
    expect(await call('PATCH', '/features/nope', { name: 'x' })).toEqual(error('Not found', 404));
    expect(await call('DELETE', '/features/nope')).toEqual(error('Not found', 404));
    expect(await call('POST', '/move', { kind: 'group', id: 'nope', index: 0 })).toEqual(error('Not found', 404));
    expect(await call('POST', '/worktrees', { repoId: 'nope', path: '/w', branch: 'b' })).toEqual(
      error('Unknown repo', 400),
    );
    expect(await call('POST', `/sessions/nope/worktrees/nope`)).toEqual(error('Not found', 404));
    expect(await call('DELETE', `/sessions/nope/worktrees/nope`)).toEqual(error('Not found', 404));
    expect(treeChanges).toBe(before);
  });

  it('answers a body that does not match the contract with 400 and the reason', async () => {
    const a = await newInitiative('a');
    const g = (await call<Group>('POST', '/groups', { initiativeId: a.id, name: 'g' })).json;
    const f = (await call<Feature>('POST', '/features', { initiativeId: a.id, name: 'f' })).json;
    const invalid = [
      ['POST', '/initiatives', { name: 1 }],
      ['PATCH', `/initiatives/${a.id}`, { name: '' }],
      ['POST', '/groups', { initiativeId: a.id }],
      ['PATCH', `/groups/${g.id}`, { name: '' }],
      ['POST', '/features', { initiativeId: a.id }],
      ['PATCH', `/features/${f.id}`, { name: '' }],
      ['POST', '/move', { kind: 'nope', id: 'x', index: 0 }],
      ['POST', '/repos', { path: 'x' }],
      ['POST', '/worktrees', { repoId: 'r', path: '/w' }],
    ] as const;
    for (const [method, path, body] of invalid) {
      const response = await call<{ error: string }>(method, path, body);
      expect(response.status, `${method} ${path}`).toBe(400);
      expect(response.json.error, `${method} ${path}`).toMatch(/"code"/);
    }
    const raw = await app.request('/api/initiatives', { method: 'POST', body: 'not json' });
    expect(raw.status).toBe(400);
  });

  it('explains refused moves and placements', async () => {
    const a = await newInitiative('a');
    const b = await newInitiative('b');
    const ga = (await call<Group>('POST', '/groups', { initiativeId: a.id, name: 'ga' })).json;
    const gb = (await call<Group>('POST', '/groups', { initiativeId: b.id, name: 'gb' })).json;
    const child = (await call<Group>('POST', '/groups', { initiativeId: a.id, parentGroupId: ga.id, name: 'c' })).json;
    const f = (await call<Feature>('POST', '/features', { initiativeId: a.id, name: 'f' })).json;
    const s = (await call<Session>('POST', '/sessions', { title: 's' })).json;
    const move = (body: object) => call('POST', '/move', body);
    const parentError = error('Parent must be a group in the same initiative', 400);
    expect(await move({ kind: 'group', id: ga.id, parentId: gb.id, index: 0 })).toEqual(parentError);
    expect(await move({ kind: 'group', id: ga.id, parentId: 'nope', index: 0 })).toEqual(parentError);
    expect(await move({ kind: 'group', id: ga.id, parentId: child.id, index: 0 })).toEqual(
      error('A group cannot move inside itself', 400),
    );
    expect(await move({ kind: 'group', id: ga.id, parentId: ga.id, index: 0 })).toEqual(
      error('A group cannot move inside itself', 400),
    );
    expect(await move({ kind: 'feature', id: f.id, parentId: b.id, index: 0 })).toEqual(
      error('Features stay in their initiative, directly or in one of its directions', 400),
    );
    expect(await move({ kind: 'feature', id: 'nope', index: 0 })).toEqual(error('Not found', 404));
    expect(await move({ kind: 'initiative', id: 'nope', index: 0 })).toEqual(error('Not found', 404));
    expect(await move({ kind: 'session', id: 'nope', index: 0 })).toEqual(error('Not found', 404));
    expect(await move({ kind: 'session', id: s.id, parentId: 'nope', index: 0 })).toEqual(
      error('Unknown initiative', 400),
    );
    const place = (body: object) => call('POST', '/sessions', { title: 't', ...body });
    expect(await place({ groupId: 'nope' })).toEqual(error('Unknown group', 400));
    expect(await place({ featureId: 'nope' })).toEqual(error('Unknown feature', 400));
    expect(await place({ groupId: gb.id, featureId: f.id })).toEqual(
      error('Direction, group, feature and initiative must match', 400),
    );
    await call('DELETE', `/groups/${gb.id}`);
    expect(await place({ groupId: gb.id })).toEqual(error('Group is archived', 400));
    await call('DELETE', `/initiatives/${b.id}`);
    expect(await place({ initiativeId: b.id })).toEqual(error('Initiative is archived', 400));
    const archived = (await call<Group>('POST', '/groups', { initiativeId: a.id, name: 'gone' })).json;
    await call('DELETE', `/groups/${archived.id}`);
    expect(await move({ kind: 'group', id: child.id, parentId: archived.id, index: 0 })).toEqual(parentError);
    expect(await call('POST', '/repos', { path: '/r' })).toMatchObject({ status: 201 });
    expect(await call('POST', '/repos', { path: '/r' })).toEqual(error('Repo already registered', 409));
  });

  it('refuses a second worktree at the same path', async () => {
    const repo = (await call<{ id: string }>('POST', '/repos', { path: '/r' })).json;
    const body = { repoId: repo.id, path: '/w', branch: 'b' };
    await call('POST', '/worktrees', body);
    expect(await call('POST', '/worktrees', body)).toEqual(error('Worktree already registered', 409));
    const s = (await call<Session>('POST', '/sessions', { title: 's' })).json;
    expect(await call('POST', `/sessions/${s.id}/worktrees/nope`)).toEqual(error('Not found', 404));
  });

  it('registers a closed worktree again in the same record, and keeps closed ones out of use', async () => {
    const repo = (await call<{ id: string }>('POST', '/repos', { path: '/r' })).json;
    const first = (await call<Worktree>('POST', '/worktrees', { repoId: repo.id, path: '/w', branch: 'b' })).json;
    db.update(worktrees).set({ removedAt: '2026-12-16T00:00:00.000Z', createdByApp: true }).run();
    const s = (await call<Session>('POST', '/sessions', { title: 's' })).json;
    expect(await call('POST', `/sessions/${s.id}/worktrees/${first.id}`)).toEqual(
      error('That worktree is closed', 400),
    );
    const feature = (
      await call<Feature>('POST', '/features', { initiativeId: (await newInitiative('x')).id, name: 'f' })
    ).json;
    const onClosed = { featureId: feature.id, repoId: repo.id, branch: 'b', worktreeId: first.id };
    expect(await call('POST', '/work-items', onClosed)).toEqual(error('That worktree is closed', 400));

    const again = await call<Worktree>('POST', '/worktrees', { repoId: repo.id, path: '/w', branch: 'c', label: 'C' });
    expect(again.status).toBe(201);
    expect(again.json).toMatchObject({ id: first.id, branch: 'c', label: 'C', removedAt: null, createdByApp: false });
    expect((await call('POST', `/sessions/${s.id}/worktrees/${first.id}`)).status).toBe(200);
    expect((await call('POST', '/work-items', onClosed)).status).toBe(201);
  });
});

describe('move results', () => {
  it('reports a successful move and tells clients', async () => {
    const a = await newInitiative('a');
    const before = treeChanges;
    expect(await call('POST', '/move', { kind: 'initiative', id: a.id, index: 0 })).toEqual({
      status: 200,
      json: { moved: true },
    });
    expect(treeChanges).toBe(before + 1);
    const g = (await call<Group>('POST', '/groups', { initiativeId: a.id, name: 'g' })).json;
    const f = (await call<Feature>('POST', '/features', { initiativeId: a.id, name: 'f' })).json;
    const s = (await call<Session>('POST', '/sessions', { title: 's' })).json;
    for (const body of [
      { kind: 'group', id: g.id, index: 0 },
      { kind: 'feature', id: f.id, index: 0 },
      { kind: 'session', id: s.id, index: 0 },
    ]) {
      expect(await call('POST', '/move', body)).toEqual({ status: 200, json: { moved: true } });
    }
  });

  it('keeps a group, feature or session where it is when no parent is given', async () => {
    const a = await newInitiative('a');
    const outer = (await call<Group>('POST', '/groups', { initiativeId: a.id, name: 'outer' })).json;
    const g1 = (await call<Group>('POST', '/groups', { initiativeId: a.id, parentGroupId: outer.id, name: 'g1' })).json;
    await call('POST', '/groups', { initiativeId: a.id, parentGroupId: outer.id, name: 'g2' });
    await call('POST', '/move', { kind: 'group', id: g1.id, index: 1 });
    expect((await tree()).initiatives[0]?.groups[0]?.groups.map((g) => g.group.name)).toEqual(['g2', 'g1']);

    const s1 = (await call<Session>('POST', '/sessions', { title: 's1', groupId: outer.id })).json;
    await call('POST', '/sessions', { title: 's2', groupId: outer.id });
    await call('POST', '/move', { kind: 'session', id: s1.id, index: 1 });
    expect((await tree()).initiatives[0]?.groups[0]?.sessions.map((s) => s.title)).toEqual(['s2', 's1']);
    expect(getSession(db, s1.id)).toMatchObject({ initiativeId: a.id, groupId: outer.id });
  });

  it('moves a group back to the top level with parentId null', async () => {
    const a = await newInitiative('a');
    const outer = (await call<Group>('POST', '/groups', { initiativeId: a.id, name: 'outer' })).json;
    const inner = (await call<Group>('POST', '/groups', { initiativeId: a.id, parentGroupId: outer.id, name: 'in' }))
      .json;
    await call('POST', '/move', { kind: 'group', id: inner.id, parentId: null, index: 0 });
    expect((await tree()).initiatives[0]?.groups.map((g) => g.group.name)).toEqual(['in', 'outer']);
  });

  it('reorders features and moves a session into a group, a feature or an initiative', async () => {
    const a = await newInitiative('a');
    const f1 = (await call<Feature>('POST', '/features', { initiativeId: a.id, name: 'f1' })).json;
    const f2 = (await call<Feature>('POST', '/features', { initiativeId: a.id, name: 'f2' })).json;
    expect(f2.order).toBe(1);
    await call('POST', '/move', { kind: 'feature', id: f1.id, parentId: a.id, index: 1 });
    expect((await tree()).initiatives[0]?.features.map((f) => f.feature.name)).toEqual(['f2', 'f1']);

    const g = (await call<Group>('POST', '/groups', { initiativeId: a.id, name: 'g' })).json;
    const s = (await call<Session>('POST', '/sessions', { title: 's' })).json;
    await call('POST', '/move', { kind: 'session', id: s.id, parentId: g.id, index: 0 });
    expect(getSession(db, s.id)).toMatchObject({ initiativeId: a.id, groupId: g.id, featureId: null });
    await call('POST', '/move', { kind: 'session', id: s.id, parentId: f2.id, index: 0 });
    expect(getSession(db, s.id)).toMatchObject({ initiativeId: a.id, groupId: null, featureId: f2.id });
    await call('POST', '/move', { kind: 'session', id: s.id, parentId: a.id, index: 0 });
    expect(getSession(db, s.id)).toMatchObject({ initiativeId: a.id, groupId: null, featureId: null });
  });
});

describe('creation details', () => {
  it('orders groups and features among their own siblings only', async () => {
    const a = await newInitiative('a');
    const b = await newInitiative('b');
    await call('POST', '/groups', { initiativeId: b.id, name: 'other' });
    await call('POST', '/features', { initiativeId: b.id, name: 'other' });
    const g1 = (await call<Group>('POST', '/groups', { initiativeId: a.id, name: 'g1' })).json;
    const g2 = (await call<Group>('POST', '/groups', { initiativeId: a.id, name: 'g2' })).json;
    const inner = (await call<Group>('POST', '/groups', { initiativeId: a.id, parentGroupId: g1.id, name: 'in' })).json;
    expect([g1.order, g2.order, inner.order]).toEqual([0, 1, 0]);
    const f1 = (await call<Feature>('POST', '/features', { initiativeId: a.id, name: 'f1' })).json;
    expect(f1).toMatchObject({ order: 0, description: '' });
  });

  it('defaults descriptions to empty and keeps a closed date when closing twice', async () => {
    const a = await newInitiative('a');
    expect(a.description).toBe('');
    const f = (await call<Feature>('POST', '/features', { initiativeId: a.id, name: 'f' })).json;
    const closed = (await call<Feature>('PATCH', `/features/${f.id}`, { closed: true })).json.closedAt;
    expect(closed).not.toBeNull();
    expect((await call<Feature>('PATCH', `/features/${f.id}`, { closed: true })).json.closedAt).toBe(closed);
    expect((await call<Feature>('PATCH', `/features/${f.id}`, { name: 'g' })).json.closedAt).toBe(closed);
    expect((await call<Feature>('DELETE', `/features/${f.id}`)).json.closedAt).toBe(closed);
  });

  it('numbers repeated slugs upwards', async () => {
    expect((await newInitiative('x')).slug).toBe('x');
    expect((await newInitiative('x')).slug).toBe('x-2');
    expect((await newInitiative('x')).slug).toBe('x-3');
    expect((await newInitiative('y', { slug: 'y' })).slug).toBe('y');
  });
});

describe('slugify', () => {
  it('turns a name into a short kebab-case slug', () => {
    expect(slugify('My Big Idea!')).toBe('my-big-idea');
    expect(slugify('--a  b--')).toBe('a-b');
    expect(slugify('Café')).toBe('cafe');
    expect(slugify('!!!')).toBe('initiative');
    expect(slugify(`${'a'.repeat(59)} b`)).toBe('a'.repeat(59));
  });
});

describe('work items', () => {
  async function setupFeature() {
    const a = await newInitiative('a');
    const f = (await call<Feature>('POST', '/features', { initiativeId: a.id, name: 'f' })).json;
    const repo = (await call<{ id: string }>('POST', '/repos', { path: '/src/app' })).json;
    return { a, f, repo };
  }

  it('lists repos', async () => {
    const { repo } = await setupFeature();
    expect((await call<{ id: string; label: string }[]>('GET', '/repos')).json).toEqual([
      { id: repo.id, path: '/src/app', remoteUrl: null, defaultBranch: 'main', label: 'app' },
    ]);
  });

  it('adds a branch to a feature, checks its PR straight away, and shows it in the tree', async () => {
    const { f, repo } = await setupFeature();
    const before = treeChanges;
    const created = await call<{ id: string; order: number }>('POST', '/work-items', {
      featureId: f.id,
      repoId: repo.id,
      branch: 'feat/x',
    });
    expect(created.status).toBe(201);
    expect(created.json).toMatchObject({ branch: 'feat/x', prState: null, worktreeId: null, order: 0 });
    expect(refreshed).toEqual([created.json.id]);
    expect(treeChanges).toBe(before + 1);
    const second = await call<{ order: number }>('POST', '/work-items', {
      featureId: f.id,
      repoId: repo.id,
      branch: 'y',
    });
    expect(second.json.order).toBe(1);
    expect((await tree()).initiatives[0]?.features[0]?.workItems.map((w) => w.branch)).toEqual(['feat/x', 'y']);
  });

  it('refuses bad work items with a reason', async () => {
    const { a, f, repo } = await setupFeature();
    const error = (message: string, status: number) => ({ status, json: { error: message } });
    const add = (body: object) =>
      call('POST', '/work-items', { featureId: f.id, repoId: repo.id, branch: 'b', ...body });
    expect(await add({ featureId: 'nope' })).toEqual(error('Unknown or closed feature', 400));
    expect(await add({ repoId: 'nope' })).toEqual(error('Unknown repo', 400));
    expect(await add({ worktreeId: 'nope' })).toEqual(error('Worktree must belong to the repo', 400));
    expect(await add({ stackedOnWorkItemId: 'nope' })).toEqual(
      error('A work item can only stack on one in the same feature', 400),
    );
    expect((await add({ branch: '' })).status).toBe(400);
    await add({});
    expect(await add({})).toEqual(error('That branch is already in this feature', 409));
    const other = (await call<Feature>('POST', '/features', { initiativeId: a.id, name: 'g' })).json;
    const elsewhere = (
      await call<{ id: string }>('POST', '/work-items', { featureId: other.id, repoId: repo.id, branch: 'b' })
    ).json;
    expect(await add({ branch: 'c', stackedOnWorkItemId: elsewhere.id })).toEqual(
      error('A work item can only stack on one in the same feature', 400),
    );
    await call('DELETE', `/features/${f.id}`);
    expect(await add({ branch: 'd' })).toEqual(error('Unknown or closed feature', 400));
  });

  it('stacks a branch on another and links a worktree of the same repo', async () => {
    const { f, repo } = await setupFeature();
    const base = (
      await call<{ id: string }>('POST', '/work-items', { featureId: f.id, repoId: repo.id, branch: 'base' })
    ).json;
    const wt = (await call<Worktree>('POST', '/worktrees', { repoId: repo.id, path: '/src/wt', branch: 'top' })).json;
    const top = await call('POST', '/work-items', {
      featureId: f.id,
      repoId: repo.id,
      branch: 'top',
      worktreeId: wt.id,
      stackedOnWorkItemId: base.id,
    });
    expect(top.json).toMatchObject({ stackedOnWorkItemId: base.id, worktreeId: wt.id });
  });

  it('refreshes on demand and deletes, letting go of sessions and stacked branches', async () => {
    const { f, repo } = await setupFeature();
    const base = (
      await call<{ id: string }>('POST', '/work-items', { featureId: f.id, repoId: repo.id, branch: 'base' })
    ).json;
    const top = (
      await call<{ id: string }>('POST', '/work-items', {
        featureId: f.id,
        repoId: repo.id,
        branch: 'top',
        stackedOnWorkItemId: base.id,
      })
    ).json;
    const s = (await call<Session>('POST', '/sessions', { title: 's', featureId: f.id })).json;
    db.update(sessions).set({ workItemId: base.id }).where(eq(sessions.id, s.id)).run();
    refreshed = [];
    expect(await call('POST', `/work-items/${base.id}/refresh`)).toMatchObject({ status: 200, json: { id: base.id } });
    expect(refreshed).toEqual([base.id]);
    expect((await call('POST', '/work-items/nope/refresh')).status).toBe(404);
    expect(await call('DELETE', `/work-items/${base.id}`)).toEqual({ status: 200, json: { deleted: true } });
    expect(getSession(db, s.id)?.workItemId).toBeNull();
    expect((await tree()).initiatives[0]?.features[0]?.workItems).toEqual([
      expect.objectContaining({ id: top.id, stackedOnWorkItemId: null }),
    ]);
    expect(await call('DELETE', `/work-items/${base.id}`)).toEqual({ status: 404, json: { error: 'Not found' } });
  });
});
