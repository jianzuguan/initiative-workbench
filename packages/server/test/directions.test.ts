import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Direction, Feature, Group, Initiative, Session, Tree } from '@iw/shared';
import { Hono } from 'hono';
import { beforeEach, describe, expect, it } from 'vitest';
import { openDb } from '../src/db/open.ts';
import { createFakeEngine } from '../src/engines/fake.ts';
import { organizationRoutes } from '../src/http/organization.ts';
import { apiRoutes } from '../src/http/routes.ts';
import { appendEvents } from '../src/store/events.ts';
import { getSession, updateSession } from '../src/store/sessions.ts';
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

const newDirection = async (initiativeId: string, name: string) =>
  (await call<Direction>('POST', '/directions', { initiativeId, name })).json;
const newFeature = async (initiativeId: string, name: string, directionId?: string) =>
  (await call<Feature>('POST', '/features', { initiativeId, name, directionId })).json;
const newSession = async (title: string, place: object = {}) =>
  (await call<Session>('POST', '/sessions', { title, ...place })).json;

describe('directions', () => {
  it('creates directions in order, exploring, and shows them in the tree', async () => {
    const a = await newInitiative('a');
    const before = treeChanges;
    const rest = await newDirection(a.id, 'REST');
    const gql = (
      await call<Direction>('POST', '/directions', { initiativeId: a.id, name: 'GraphQL', description: 'why' })
    ).json;
    expect(treeChanges).toBe(before + 2);
    expect(rest).toMatchObject({ initiativeId: a.id, state: 'exploring', order: 0, description: '' });
    expect(gql).toMatchObject({ order: 1, description: 'why' });
    const [node] = (await tree()).initiatives;
    expect(node?.directions.map((d) => d.direction.name)).toEqual(['REST', 'GraphQL']);
  });

  it('refuses a direction in an unknown or archived initiative', async () => {
    const a = await newInitiative('a');
    await call('DELETE', `/initiatives/${a.id}`);
    for (const initiativeId of [a.id, 'nope']) {
      expect(await call('POST', '/directions', { initiativeId, name: 'd' })).toEqual({
        status: 400,
        json: { error: 'Unknown or archived initiative' },
      });
    }
    expect((await call('POST', '/directions', { name: 'd' })).status).toBe(400);
  });

  it('marks a direction chosen or dropped, renames it, and archives it', async () => {
    const a = await newInitiative('a');
    const d = await newDirection(a.id, 'd');
    const chosen = await call<Direction>('PATCH', `/directions/${d.id}`, { state: 'chosen', name: 'D' });
    expect(chosen).toMatchObject({ status: 200, json: { state: 'chosen', name: 'D' } });
    expect((await call('PATCH', `/directions/${d.id}`, { state: 'maybe' })).status).toBe(400);
    expect(await call('PATCH', '/directions/nope', { state: 'dropped' })).toEqual({
      status: 404,
      json: { error: 'Not found' },
    });
    // An empty change returns the row as it is.
    expect((await call<Direction>('PATCH', `/directions/${d.id}`, {})).json).toMatchObject({ id: d.id, name: 'D' });
    const s = await newSession('s', { directionId: d.id });
    const archived = await call<Direction>('DELETE', `/directions/${d.id}`);
    expect(archived.json.archivedAt).toEqual(expect.any(String));
    const after = await tree();
    expect(after.initiatives[0]?.directions).toEqual([]);
    // Its sessions stay reachable.
    expect(after.unsorted.sessions.map((x) => x.id)).toEqual([s.id]);
    expect(await call('DELETE', '/directions/nope')).toEqual({ status: 404, json: { error: 'Not found' } });
  });

  it('holds its own features and sessions, apart from the initiative’s, and rolls their counts up', async () => {
    const a = await newInitiative('a');
    const d = await newDirection(a.id, 'd');
    const top = await newFeature(a.id, 'top');
    const inDir = await newFeature(a.id, 'inside', d.id);
    expect([top.order, inDir.order]).toEqual([0, 0]);
    expect(inDir.directionId).toBe(d.id);
    const loose = await newSession('loose', { initiativeId: a.id });
    const direct = await newSession('direct', { directionId: d.id });
    const featured = await newSession('featured', { featureId: inDir.id });
    expect(direct).toMatchObject({ initiativeId: a.id, directionId: d.id, groupId: null, featureId: null });
    // A session in a feature of a direction is in that direction too.
    expect(featured).toMatchObject({ initiativeId: a.id, directionId: d.id, featureId: inDir.id });
    expect(direct.order).toBe(0);
    const [node] = (await tree()).initiatives;
    expect(node?.features.map((f) => f.feature.name)).toEqual(['top']);
    expect(node?.sessions.map((s) => s.id)).toEqual([loose.id]);
    const [dir] = node?.directions ?? [];
    expect(dir?.features.map((f) => f.feature.name)).toEqual(['inside']);
    expect(dir?.features[0]?.sessions.map((s) => s.id)).toEqual([featured.id]);
    expect(dir?.sessions.map((s) => s.id)).toEqual([direct.id]);
    expect(dir?.counts.idle).toBe(2);
    expect(node?.counts.idle).toBe(3);
    expect((await tree()).unsorted.sessions).toEqual([]);
  });

  it('refuses features and sessions in a direction that does not fit', async () => {
    const a = await newInitiative('a');
    const b = await newInitiative('b');
    const d = await newDirection(a.id, 'd');
    const other = await newDirection(a.id, 'other');
    const gone = await newDirection(a.id, 'gone');
    await call('DELETE', `/directions/${gone.id}`);
    const refusedFeature = { status: 400, json: { error: 'Direction must be an active direction of the initiative' } };
    expect(await call('POST', '/features', { initiativeId: b.id, directionId: d.id, name: 'f' })).toEqual(
      refusedFeature,
    );
    expect(await call('POST', '/features', { initiativeId: a.id, directionId: gone.id, name: 'f' })).toEqual(
      refusedFeature,
    );
    expect(await call('POST', '/features', { initiativeId: a.id, directionId: 'nope', name: 'f' })).toEqual(
      refusedFeature,
    );
    const f = await newFeature(a.id, 'f', d.id);
    const g = (await call<Group>('POST', '/groups', { initiativeId: a.id, name: 'g' })).json;
    const refused = async (place: object, error: string) =>
      expect(await call('POST', '/sessions', { title: 's', ...place })).toEqual({ status: 400, json: { error } });
    await refused({ directionId: 'nope' }, 'Unknown direction');
    await refused({ directionId: gone.id }, 'Direction is archived');
    await refused({ directionId: d.id, groupId: g.id }, 'Groups sit directly under an initiative, not a direction');
    await refused({ directionId: other.id, featureId: f.id }, 'That feature belongs to another direction');
    await refused({ directionId: d.id, initiativeId: b.id }, 'Direction, group, feature and initiative must match');
    expect((await call('POST', '/sessions', { title: 's', directionId: d.id, featureId: f.id })).status).toBe(201);
  });

  it('orders features within their own direction', async () => {
    const a = await newInitiative('a');
    const d = await newDirection(a.id, 'd');
    await newFeature(a.id, 'top');
    await newFeature(a.id, 'top2');
    expect((await newFeature(a.id, 'in', d.id)).order).toBe(0);
    expect((await newFeature(a.id, 'top3')).order).toBe(2);
  });
});

describe('moving with directions', () => {
  it('reorders directions within their initiative only', async () => {
    const a = await newInitiative('a');
    const b = await newInitiative('b');
    const d1 = await newDirection(a.id, 'd1');
    await newDirection(a.id, 'd2');
    await newDirection(b.id, 'elsewhere');
    expect(await call('POST', '/move', { kind: 'direction', id: d1.id, index: 1 })).toEqual({
      status: 200,
      json: { moved: true },
    });
    expect((await call('POST', '/move', { kind: 'direction', id: d1.id, parentId: a.id, index: 1 })).status).toBe(200);
    expect((await tree()).initiatives[0]?.directions.map((d) => d.direction.name)).toEqual(['d2', 'd1']);
    expect(await call('POST', '/move', { kind: 'direction', id: d1.id, parentId: b.id, index: 0 })).toEqual({
      status: 400,
      json: { error: 'Directions stay in their initiative' },
    });
    expect((await call('POST', '/move', { kind: 'direction', id: 'nope', index: 0 })).status).toBe(404);
  });

  it('moves a feature into a direction and out again, taking its sessions along', async () => {
    const a = await newInitiative('a');
    const d = await newDirection(a.id, 'd');
    await newFeature(a.id, 'already', d.id);
    const f = await newFeature(a.id, 'f');
    const s = await newSession('s', { featureId: f.id });
    expect((await call('POST', '/move', { kind: 'feature', id: f.id, parentId: d.id, index: 0 })).status).toBe(200);
    expect(getSession(db, s.id)?.directionId).toBe(d.id);
    let [node] = (await tree()).initiatives;
    expect(node?.features).toEqual([]);
    expect(node?.directions[0]?.features.map((x) => x.feature.name)).toEqual(['f', 'already']);
    expect(node?.directions[0]?.features[0]?.sessions.map((x) => x.id)).toEqual([s.id]);

    await call('POST', '/move', { kind: 'feature', id: f.id, parentId: a.id, index: 0 });
    expect(getSession(db, s.id)?.directionId).toBe(null);
    [node] = (await tree()).initiatives;
    expect(node?.features.map((x) => x.feature.name)).toEqual(['f']);
    // Without a parent, it stays in its place.
    await call('POST', '/move', { kind: 'feature', id: f.id, index: 0 });
    expect((await tree()).initiatives[0]?.features.map((x) => x.feature.name)).toEqual(['f']);
  });

  it('refuses to move a feature into another initiative’s or an archived direction', async () => {
    const a = await newInitiative('a');
    const b = await newInitiative('b');
    const theirs = await newDirection(b.id, 'theirs');
    const gone = await newDirection(a.id, 'gone');
    await call('DELETE', `/directions/${gone.id}`);
    const f = await newFeature(a.id, 'f');
    for (const parentId of [theirs.id, gone.id, 'nope']) {
      expect(await call('POST', '/move', { kind: 'feature', id: f.id, parentId, index: 0 })).toEqual({
        status: 400,
        json: { error: 'Features stay in their initiative, directly or in one of its directions' },
      });
    }
  });

  it('moves a session into a direction, out to the initiative, and keeps it there when unmoved', async () => {
    const a = await newInitiative('a');
    const d = await newDirection(a.id, 'd');
    const s = await newSession('s');
    const there = await newSession('there', { directionId: d.id });
    await call('POST', '/move', { kind: 'session', id: s.id, parentId: d.id, index: 0 });
    expect(getSession(db, s.id)).toMatchObject({ initiativeId: a.id, directionId: d.id, groupId: null });
    expect((await tree()).initiatives[0]?.directions[0]?.sessions.map((x) => x.id)).toEqual([s.id, there.id]);
    await call('POST', '/move', { kind: 'session', id: s.id, index: 1 });
    expect((await tree()).initiatives[0]?.directions[0]?.sessions.map((x) => x.id)).toEqual([there.id, s.id]);
    await call('POST', '/move', { kind: 'session', id: s.id, parentId: a.id, index: 0 });
    expect(getSession(db, s.id)).toMatchObject({ initiativeId: a.id, directionId: null });
    expect((await tree()).initiatives[0]?.sessions.map((x) => x.id)).toEqual([s.id]);
  });

  it('carries a session’s direction to its branches', async () => {
    const a = await newInitiative('a');
    const d = await newDirection(a.id, 'd');
    const s = await newSession('s', { directionId: d.id });
    updateSession(db, s.id, { engineSessionId: 'e1', status: 'ready_for_review' });
    appendEvents(db, s.id, { bodies: [{ type: 'user_message', text: 'hi' }] });
    const branch = await call<Session>('POST', `/sessions/${s.id}/branch`, {});
    expect(branch.status).toBe(201);
    expect(branch.json.directionId).toBe(d.id);
  });
});
