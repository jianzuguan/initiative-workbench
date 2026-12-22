import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Node, Session, Tree, TreeNode, Worktree } from '@iw/shared';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { beforeEach, describe, expect, it } from 'vitest';
import { openDb } from '../src/db/open.ts';
import { sessions, worktrees } from '../src/db/schema.ts';
import { createFakeEngine } from '../src/engines/fake.ts';
import { organizationRoutes } from '../src/http/organization.ts';
import { apiRoutes } from '../src/http/routes.ts';
import { archiveSession } from '../src/store/branch.ts';
import { slugify } from '../src/store/nodes.ts';
import { createSession, getSession } from '../src/store/sessions.ts';
import { SupervisorRegistry } from '../src/supervisor/session-supervisor.ts';

let app: Hono;
let db: ReturnType<typeof openDb>;
let treeChanges: number;
let root: string;
let refreshed: string[];
let changedSessions: Session[];

beforeEach(() => {
  db = openDb(':memory:');
  treeChanges = 0;
  refreshed = [];
  changedSessions = [];
  root = mkdtempSync(join(tmpdir(), 'iw-org-'));
  const registry = new SupervisorRegistry(db, createFakeEngine(), { onEvents: () => {}, onSession: () => {} });
  app = new Hono();
  app.route(
    '/api',
    apiRoutes({
      db,
      registry,
      health: { ok: true, version: '0', engine: 'fake', authMode: 'oauth', pid: 1 },
      defaultCwd: join(root, 'unsorted'),
      nodesRoot: root,
      home: '/tmp/iw-home',
      onSessionCreated: (session) => changedSessions.push(session),
      fork: async (id) => `${id}-fork`,
      killTerminal: () => {},
      git: async () => '',
    }),
  );
  app.route(
    '/api',
    organizationRoutes({
      db,
      onTreeChanged: () => treeChanges++,
      refreshWorkItem: async (id) => {
        refreshed.push(id);
      },
      archiveSession: async (id) => archiveSession(db, id, 't'),
      onSessionChanged: (session) => changedSessions.push(session),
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
const newNode = async (name: string, parentId?: string) =>
  (await call<Node>('POST', '/nodes', { name, ...(parentId ? { parentId } : {}) })).json;
const newSession = async (parentId?: string, extra: object = {}) =>
  (await call<Session>('POST', '/sessions', { title: 's', ...(parentId ? { parentId } : {}), ...extra })).json;
const error = (message: string, status: number) => ({ status, json: { error: message } });
const move = (body: object) => call('POST', '/move', body);
/** The tree as names, e.g. ['a', ['b', 's']]. */
const shape = (entries: TreeNode[]): unknown[] =>
  entries.map((e) => {
    const name = e.kind === 'node' ? e.node?.name : e.session?.title;
    return e.children.length ? [name, shape(e.children)] : name;
  });

describe('nodes', () => {
  it('makes a node with no folder yet, and notifies the tree', async () => {
    const { status, json } = await call<Node>('POST', '/nodes', { name: 'New node' });
    expect(status).toBe(201);
    expect(json).toMatchObject({ name: 'New node', parentId: null, cwd: null, order: 0 });
    expect(treeChanges).toBe(1);
  });

  it('gives a top-level node its folder with its first chat, named after what it is called by then', async () => {
    const a = await newNode('New node');
    await call('PATCH', `/nodes/${a.id}`, { name: 'Voice Pipeline!' });
    const inner = await newNode('inner', a.id);
    expect((await newSession(inner.id)).cwd).toBe(join(root, 'voice-pipeline'));
    expect((await call<Node[]>('GET', '/tree')).status).toBe(200);
    expect((await tree()).nodes[0]?.node?.cwd).toBe(join(root, 'voice-pipeline'));
    expect((await newSession(a.id)).cwd).toBe(join(root, 'voice-pipeline'));
    const again = await newNode('Voice pipeline');
    expect((await newSession(again.id)).cwd).toBe(join(root, 'voice-pipeline-2'));
    expect((await newSession((await newNode('Unsorted')).id)).cwd).toBe(join(root, 'unsorted-2'));
    expect((await newSession((await newNode('!!!')).id)).cwd).toBe(join(root, 'node'));
  });

  it('nests nodes in nodes and in sessions; nested nodes use their ancestor folder', async () => {
    const a = await newNode('a');
    const b = await newNode('b', a.id);
    const c = await newNode('c', a.id);
    expect(b).toMatchObject({ parentId: a.id, cwd: null, order: 0 });
    expect(c.order).toBe(1);
    const s = await newSession(b.id);
    expect(s).toMatchObject({ parentId: b.id, cwd: join(root, 'a') });
    const underChat = await newNode('under chat', s.id);
    expect(underChat.parentId).toBe(s.id);
    const t = await newSession(underChat.id, { kind: 'terminal' });
    expect(t).toMatchObject({ engine: 'shell', kind: 'terminal', cwd: '/tmp/iw-home' });
    expect(shape((await tree()).nodes)).toEqual([['a', [['b', [['s', [['under chat', ['s']]]]]], 'c']]]);
  });

  it('runs a chat under a node with its own folder there, and under a chat in that chat folder', async () => {
    const a = await newNode('a');
    const b = await newNode('b', a.id);
    await call('PATCH', `/nodes/${b.id}`, { cwd: join(root, 'elsewhere') });
    const s = await newSession(b.id);
    expect(s.cwd).toBe(join(root, 'elsewhere'));
    db.update(sessions)
      .set({ cwd: join(root, 'chat-folder') })
      .where(eq(sessions.id, s.id))
      .run();
    expect((await newSession(s.id)).cwd).toBe(join(root, 'chat-folder'));
    expect((await newSession()).cwd).toBe(join(root, 'unsorted'));
  });

  it('renames, clears a folder, and archives on delete so it leaves the tree', async () => {
    const a = await newNode('a');
    expect((await call<Node>('PATCH', `/nodes/${a.id}`, { name: 'b' })).json.name).toBe('b');
    expect((await call<Node>('PATCH', `/nodes/${a.id}`, { cwd: null })).json.cwd).toBeNull();
    expect(await call('PATCH', `/nodes/${a.id}`, {})).toMatchObject({ status: 200, json: { id: a.id } });
    const before = treeChanges;
    expect((await call<Node>('DELETE', `/nodes/${a.id}`)).json.archivedAt).not.toBeNull();
    expect(treeChanges).toBe(before + 1);
    expect((await tree()).nodes).toEqual([]);
    expect(await call('PATCH', '/nodes/nope', { name: 'x' })).toEqual(error('Not found', 404));
    expect(await call('DELETE', '/nodes/nope')).toEqual(error('Not found', 404));
    expect((await call('POST', '/nodes', { name: '' })).status).toBe(400);
  });

  it('refuses to put anything under an unknown or archived place', async () => {
    const a = await newNode('a');
    const b = await newNode('b', a.id);
    await call('DELETE', `/nodes/${a.id}`);
    const before = treeChanges;
    expect(await call('POST', '/nodes', { name: 'x', parentId: 'nope' })).toEqual(error('Unknown parent', 400));
    expect(await call('POST', '/nodes', { name: 'x', parentId: b.id })).toEqual(error('That place is archived', 400));
    expect(await call('POST', '/sessions', { title: 's', parentId: 'nope' })).toEqual(error('Unknown parent', 400));
    expect(await call('POST', '/sessions', { title: 's', parentId: b.id })).toEqual(
      error('That place is archived', 400),
    );
    expect(treeChanges).toBe(before);
  });

  it('keeps sessions with no parent in Unsorted, appending after their siblings', async () => {
    const first = await newSession();
    const second = await newSession();
    expect([first.order, second.order]).toEqual([0, 1]);
    expect((await tree()).unsorted.sessions.map((e) => e.session?.id)).toEqual([first.id, second.id]);
  });

  it('starts a terminal at home even under a node, still places it there, and gives the node no folder', async () => {
    const a = await newNode('a');
    const t = await newSession(a.id, { kind: 'terminal' });
    expect(t).toMatchObject({ parentId: a.id, cwd: '/tmp/iw-home' });
    expect((await call<Node>('PATCH', `/nodes/${a.id}`, {})).json.cwd).toBeNull();
    expect((await newSession(a.id)).cwd).toBe(join(root, 'a'));
  });
});

describe('move', () => {
  it('reorders nodes and tells clients', async () => {
    const a = await newNode('a');
    const b = await newNode('b');
    const before = treeChanges;
    expect(await move({ kind: 'node', id: b.id, index: 0 })).toEqual({ status: 200, json: { moved: true } });
    expect(treeChanges).toBe(before + 1);
    expect(shape((await tree()).nodes)).toEqual(['b', 'a']);
    expect(a.parentId).toBeNull();
  });

  it('moves a node into another node, under a session, and back to the top', async () => {
    const a = await newNode('a');
    const b = await newNode('b');
    const s = await newSession(a.id);
    await move({ kind: 'node', id: b.id, parentId: a.id, index: 0 });
    expect(shape((await tree()).nodes)).toEqual([['a', ['b', 's']]]);
    await move({ kind: 'node', id: b.id, parentId: s.id, index: 0 });
    expect(shape((await tree()).nodes)).toEqual([['a', [['s', ['b']]]]]);
    await move({ kind: 'node', id: b.id, parentId: null, index: 0 });
    expect(shape((await tree()).nodes)).toEqual(['b', ['a', ['s']]]);
  });

  it('keeps a node or session where it is when no parent is given', async () => {
    const a = await newNode('a');
    const b = await newNode('b', a.id);
    const s = await newSession(a.id);
    await move({ kind: 'node', id: b.id, index: 0 });
    await move({ kind: 'session', id: s.id, index: 0 });
    expect(shape((await tree()).nodes)).toEqual([['a', ['b', 's']]]);
  });

  it('moves an Unsorted session into a node, under another session, and back', async () => {
    const a = await newNode('a');
    const s = await newSession();
    const other = await newSession(a.id);
    await move({ kind: 'session', id: s.id, parentId: a.id, index: 0 });
    expect(getSession(db, s.id)?.parentId).toBe(a.id);
    expect(getSession(db, other.id)?.order).toBe(1);
    await move({ kind: 'session', id: s.id, parentId: other.id, index: 0 });
    expect(getSession(db, s.id)?.parentId).toBe(other.id);
    await move({ kind: 'session', id: s.id, parentId: null, index: 0 });
    expect((await tree()).unsorted.sessions.map((e) => e.session?.id)).toEqual([s.id]);
  });

  it('refuses a move inside itself, to an unknown or archived place, and of a fork, explaining why', async () => {
    const a = await newNode('a');
    const b = await newNode('b', a.id);
    const s = await newSession(b.id);
    const gone = await newNode('gone');
    await call('DELETE', `/nodes/${gone.id}`);
    const before = treeChanges;
    const inside = error('Nothing can move inside itself', 400);
    expect(await move({ kind: 'node', id: a.id, parentId: a.id, index: 0 })).toEqual(inside);
    expect(await move({ kind: 'node', id: a.id, parentId: b.id, index: 0 })).toEqual(inside);
    expect(await move({ kind: 'node', id: a.id, parentId: s.id, index: 0 })).toEqual(inside);
    expect(await move({ kind: 'session', id: s.id, parentId: s.id, index: 0 })).toEqual(inside);
    expect(await move({ kind: 'node', id: a.id, parentId: 'nope', index: 0 })).toEqual(error('Unknown parent', 400));
    expect(await move({ kind: 'session', id: s.id, parentId: gone.id, index: 0 })).toEqual(
      error('That place is archived', 400),
    );
    expect(await move({ kind: 'node', id: 'nope', index: 0 })).toEqual(error('Not found', 404));
    expect(await move({ kind: 'session', id: 'nope', index: 0 })).toEqual(error('Not found', 404));
    const fork = createSession(db, { id: 'f', engine: 'fake', title: 'f', cwd: '/', parentId: s.id, kind: 'temp' });
    expect(await move({ kind: 'session', id: fork.id, parentId: a.id, index: 0 })).toEqual(
      error('A fork stays under the session it came from', 400),
    );
    expect(await move({ kind: 'session', id: fork.id, index: 0 })).toEqual({ status: 200, json: { moved: true } });
    expect(treeChanges).toBe(before + 1);
    expect((await move({ kind: 'feature', id: a.id, index: 0 })).status).toBe(400);
  });

  it('lets go of the git branch when a session moves away from its node', async () => {
    const a = await newNode('a');
    const f = await newNode('f', a.id);
    const g = await newNode('g', f.id);
    const repo = (await call<{ id: string }>('POST', '/repos', { path: '/r' })).json;
    const item = (await call<{ id: string }>('POST', '/work-items', { nodeId: f.id, repoId: repo.id, branch: 'b' }))
      .json;
    const s = await newSession(g.id);
    const kept = await newSession(f.id);
    db.update(sessions).set({ workItemId: item.id }).run();
    await move({ kind: 'session', id: s.id, parentId: f.id, index: 0 });
    expect(getSession(db, s.id)?.workItemId).toBe(item.id);
    await move({ kind: 'session', id: s.id, parentId: a.id, index: 0 });
    expect(getSession(db, s.id)?.workItemId).toBeNull();
    expect(getSession(db, kept.id)?.workItemId).toBe(item.id);
    await move({ kind: 'node', id: g.id, parentId: a.id, index: 0 });
    expect(getSession(db, kept.id)?.workItemId).toBe(item.id);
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

describe('worktree refusals', () => {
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
    const node = await newNode('x');
    const onClosed = { nodeId: node.id, repoId: repo.id, branch: 'b', worktreeId: first.id };
    expect(await call('POST', '/work-items', onClosed)).toEqual(error('That worktree is closed', 400));

    const again = await call<Worktree>('POST', '/worktrees', { repoId: repo.id, path: '/w', branch: 'c', label: 'C' });
    expect(again.status).toBe(201);
    expect(again.json).toMatchObject({ id: first.id, branch: 'c', label: 'C', removedAt: null, createdByApp: false });
    expect((await call('POST', `/sessions/${s.id}/worktrees/${first.id}`)).status).toBe(200);
    expect((await call('POST', '/work-items', onClosed)).status).toBe(201);
  });
});

describe('slugify', () => {
  it('turns a name into a short kebab-case slug', () => {
    expect(slugify('My Big Idea!')).toBe('my-big-idea');
    expect(slugify('--a  b--')).toBe('a-b');
    expect(slugify('Café')).toBe('cafe');
    expect(slugify('!!!')).toBe('node');
    expect(slugify(`${'a'.repeat(59)} b`)).toBe('a'.repeat(59));
  });
});

describe('work items', () => {
  async function setupFeature() {
    const a = await newNode('a');
    const f = await newNode('f', a.id);
    const repo = (await call<{ id: string }>('POST', '/repos', { path: '/src/app' })).json;
    return { a, f, repo };
  }

  it('lists repos', async () => {
    const { repo } = await setupFeature();
    expect((await call<{ id: string; label: string }[]>('GET', '/repos')).json).toEqual([
      { id: repo.id, path: '/src/app', remoteUrl: null, defaultBranch: 'main', label: 'app' },
    ]);
  });

  it('adds a branch to a node, checks its PR straight away, and shows it in the tree', async () => {
    const { f, repo } = await setupFeature();
    const before = treeChanges;
    const created = await call<{ id: string; order: number }>('POST', '/work-items', {
      nodeId: f.id,
      repoId: repo.id,
      branch: 'feat/x',
    });
    expect(created.status).toBe(201);
    expect(created.json).toMatchObject({ branch: 'feat/x', prState: null, worktreeId: null, order: 0 });
    expect(refreshed).toEqual([created.json.id]);
    expect(treeChanges).toBe(before + 1);
    const second = await call<{ order: number }>('POST', '/work-items', {
      nodeId: f.id,
      repoId: repo.id,
      branch: 'y',
    });
    expect(second.json.order).toBe(1);
    expect((await tree()).nodes[0]?.children[0]?.workItems.map((w) => w.branch)).toEqual(['feat/x', 'y']);
  });

  it('refuses bad work items with a reason', async () => {
    const { a, f, repo } = await setupFeature();
    const error = (message: string, status: number) => ({ status, json: { error: message } });
    const add = (body: object) => call('POST', '/work-items', { nodeId: f.id, repoId: repo.id, branch: 'b', ...body });
    expect(await add({ nodeId: 'nope' })).toEqual(error('Unknown or archived node', 400));
    expect(await add({ repoId: 'nope' })).toEqual(error('Unknown repo', 400));
    expect(await add({ worktreeId: 'nope' })).toEqual(error('Worktree must belong to the repo', 400));
    expect(await add({ stackedOnWorkItemId: 'nope' })).toEqual(
      error('A branch can only stack on one on the same node', 400),
    );
    expect((await add({ branch: '' })).status).toBe(400);
    await add({});
    expect(await add({})).toEqual(error('That branch is already on this node', 409));
    const other = await newNode('g', a.id);
    const elsewhere = (
      await call<{ id: string }>('POST', '/work-items', { nodeId: other.id, repoId: repo.id, branch: 'b' })
    ).json;
    expect(await add({ branch: 'c', stackedOnWorkItemId: elsewhere.id })).toEqual(
      error('A branch can only stack on one on the same node', 400),
    );
    await call('DELETE', `/nodes/${f.id}`);
    expect(await add({ branch: 'd' })).toEqual(error('Unknown or archived node', 400));
  });

  it('stacks a branch on another and links a worktree of the same repo', async () => {
    const { f, repo } = await setupFeature();
    const base = (await call<{ id: string }>('POST', '/work-items', { nodeId: f.id, repoId: repo.id, branch: 'base' }))
      .json;
    const wt = (await call<Worktree>('POST', '/worktrees', { repoId: repo.id, path: '/src/wt', branch: 'top' })).json;
    const top = await call('POST', '/work-items', {
      nodeId: f.id,
      repoId: repo.id,
      branch: 'top',
      worktreeId: wt.id,
      stackedOnWorkItemId: base.id,
    });
    expect(top.json).toMatchObject({ stackedOnWorkItemId: base.id, worktreeId: wt.id });
  });

  it('refreshes on demand and deletes, letting go of sessions and stacked branches', async () => {
    const { f, repo } = await setupFeature();
    const base = (await call<{ id: string }>('POST', '/work-items', { nodeId: f.id, repoId: repo.id, branch: 'base' }))
      .json;
    const top = (
      await call<{ id: string }>('POST', '/work-items', {
        nodeId: f.id,
        repoId: repo.id,
        branch: 'top',
        stackedOnWorkItemId: base.id,
      })
    ).json;
    const s = (await call<Session>('POST', '/sessions', { title: 's', parentId: f.id })).json;
    db.update(sessions).set({ workItemId: base.id }).where(eq(sessions.id, s.id)).run();
    refreshed = [];
    expect(await call('POST', `/work-items/${base.id}/refresh`)).toMatchObject({ status: 200, json: { id: base.id } });
    expect(refreshed).toEqual([base.id]);
    expect((await call('POST', '/work-items/nope/refresh')).status).toBe(404);
    expect(await call('DELETE', `/work-items/${base.id}`)).toEqual({ status: 200, json: { deleted: true } });
    expect(getSession(db, s.id)?.workItemId).toBeNull();
    expect((await tree()).nodes[0]?.children[0]?.workItems).toEqual([
      expect.objectContaining({ id: top.id, stackedOnWorkItemId: null }),
    ]);
    expect(await call('DELETE', `/work-items/${base.id}`)).toEqual({ status: 404, json: { error: 'Not found' } });
  });
});

describe('turning a node into a terminal', () => {
  const toTerminal = (id: string) => call<Session>('POST', `/nodes/${id}/terminal`, {});

  it('keeps its name, place, git branches and children, and is still a node for everything put under it', async () => {
    const first = await newNode('first');
    const a = await newNode('a');
    await newNode('last');
    const chat = await newSession(a.id, { title: 'chat' });
    await newNode('inner', a.id);
    const repo = (await call<{ id: string }>('POST', '/repos', { path: '/code/app' })).json;
    await call('POST', '/work-items', { nodeId: a.id, repoId: repo.id, branch: 'b' });

    const { status, json: terminal } = await toTerminal(a.id);
    expect(status).toBe(201);
    expect(changedSessions.at(-1)?.id).toBe(terminal.id);
    expect(terminal).toMatchObject({ kind: 'terminal', engine: 'shell', title: 'a', cwd: '/tmp/iw-home' });
    const { nodes, unsorted } = await tree();
    expect(shape(nodes)).toEqual(['first', ['a', ['inner', 'chat']], 'last']);
    expect(nodes[1]).toMatchObject({ session: { id: terminal.id }, workItems: [{ branch: 'b' }] });
    expect(unsorted.sessions).toEqual([]);

    // New chats keep the node's folder, and the terminal takes no place among the sessions under the node.
    expect(await newSession(a.id, { title: 'second' })).toMatchObject({ cwd: chat.cwd, order: 1 });
    expect((await move({ kind: 'node', id: a.id, parentId: first.id, index: 0 })).status).toBe(200);
    expect(shape((await tree()).nodes)).toEqual([['first', [['a', ['inner', 'chat', 'second']]]], 'last']);
  });

  it('refuses a node that is missing, archived or already a terminal', async () => {
    const a = await newNode('a');
    const inner = await newNode('inner', a.id);
    expect(await toTerminal('nope')).toEqual(error('Not found', 404));
    await toTerminal(inner.id);
    expect(await toTerminal(inner.id)).toEqual(error('This node is already a terminal', 409));
    const other = await newNode('other', a.id);
    await call('DELETE', `/nodes/${a.id}`);
    expect(await toTerminal(other.id)).toEqual(error('That place is archived', 400));
  });

  it('turns back into a plain node when only the terminal is archived, and can be turned again', async () => {
    const a = await newNode('a');
    await newSession(a.id, { title: 'chat' });
    const terminal = (await toTerminal(a.id)).json;
    const archived = await call<Session[]>('POST', `/sessions/${terminal.id}/archive`, {});
    expect(archived.json.map((s) => s.id)).toEqual([terminal.id]);
    const [plain] = (await tree()).nodes;
    expect(plain).not.toHaveProperty('session');
    expect(shape([plain as TreeNode])).toEqual([['a', ['chat']]]);
    expect((await toTerminal(a.id)).status).toBe(201);
  });

  it('renames its terminal with the node, and archives it with the node', async () => {
    const a = await newNode('a');
    const terminal = (await toTerminal(a.id)).json;
    changedSessions = [];
    await call('PATCH', `/nodes/${a.id}`, { cwd: '/x' });
    expect(changedSessions).toEqual([]);
    await call('PATCH', `/nodes/${a.id}`, { name: 'b' });
    expect(changedSessions).toMatchObject([{ id: terminal.id, title: 'b' }]);
    await call('DELETE', `/nodes/${a.id}`);
    expect(getSession(db, terminal.id)?.archivedAt).toBe('t');
    expect(await tree()).toMatchObject({ nodes: [], unsorted: { sessions: [] } });
  });

  it('lets its terminal go once that is moved out on its own', async () => {
    const top = await newNode('top');
    const a = await newNode('a', top.id);
    const terminal = (await toTerminal(a.id)).json;
    // Archiving the place above leaves the terminal in Unsorted, from where it can be moved.
    await call('DELETE', `/nodes/${top.id}`);
    expect(shape((await tree()).unsorted.sessions)).toEqual(['a']);
    const home = await newNode('home');
    await move({ kind: 'session', id: terminal.id, parentId: home.id, index: 0 });
    expect(shape((await tree()).nodes)).toEqual([['home', ['a']]]);
    expect((await newSession(home.id)).order).toBe(1);
  });
});
