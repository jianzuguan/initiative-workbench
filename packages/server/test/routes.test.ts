import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Session, StoredEvent } from '@iw/shared';
import { describe, expect, it, vi } from 'vitest';
import { openDb } from '../src/db/open.ts';
import { createFakeEngine } from '../src/engines/fake.ts';
import type { RunGit } from '../src/git/worktrees.ts';
import { apiRoutes } from '../src/http/routes.ts';
import { appendEvents } from '../src/store/events.ts';
import { updateSession } from '../src/store/sessions.ts';
import { setTerminalStartFolder } from '../src/store/settings.ts';
import { SupervisorRegistry } from '../src/supervisor/session-supervisor.ts';

function setup(delayMs = 0, fork = (id: string) => Promise.resolve(`${id}-fork`), git: RunGit = async () => 'main\n') {
  const db = openDb(':memory:');
  const created: Session[] = [];
  const killed: string[] = [];
  const registry = new SupervisorRegistry(db, createFakeEngine({ delayMs }), {
    onEvents: () => {},
    onSession: () => {},
  });
  const app = apiRoutes({
    db,
    registry,
    health: { ok: true, version: 'test', engine: 'fake', authMode: 'oauth', pid: 1 },
    defaultCwd: '/tmp/iw-routes-test',
    nodesRoot: '/tmp/iw-routes-test-nodes',
    home: '/tmp/iw-home',
    onSessionCreated: (session) => created.push(session),
    fork,
    killTerminal: (id) => killed.push(id),
    git,
  });
  const post = (path: string, body: string) =>
    app.request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
  return { app, db, post, created, killed };
}

async function createSession(post: ReturnType<typeof setup>['post']): Promise<Session> {
  return (await post('/sessions', '{"title":"one"}')).json() as Promise<Session>;
}

const waitFor = async (check: () => Promise<boolean>) => {
  for (let i = 0; i < 50; i++) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('timed out');
};

describe('API routes', () => {
  it('reports health', async () => {
    const { app } = setup();
    expect(await (await app.request('/health')).json()).toEqual({
      ok: true,
      version: 'test',
      engine: 'fake',
      authMode: 'oauth',
      pid: 1,
    });
  });

  it('creates a session, announces it, and lists it', async () => {
    const { app, post, created } = setup();
    const response = await post('/sessions', '{"title":"one"}');
    expect(response.status).toBe(201);
    const session = (await response.json()) as Session;
    expect(session).toMatchObject({ title: 'one', status: 'idle', cwd: '/tmp/iw-routes-test' });
    expect(created.map((s) => s.id)).toEqual([session.id]);
    expect(((await (await app.request('/sessions')).json()) as Session[]).map((s) => s.id)).toEqual([session.id]);
    expect(await (await app.request(`/sessions/${session.id}`)).json()).toEqual(session);
  });

  it('rejects invalid bodies and malformed JSON with 400', async () => {
    const { post } = setup();
    const rejected = async (response: Response) => {
      expect(response.status).toBe(400);
      expect(((await response.json()) as { error: string }).error).toEqual(expect.any(String));
    };
    await rejected(await post('/sessions', '{"title":""}'));
    await rejected(await post('/sessions', 'not json'));
    const session = await createSession(post);
    await rejected(await post(`/sessions/${session.id}/messages`, '{"text":""}'));
    await rejected(await post(`/sessions/${session.id}/messages`, '{'));
  });

  it('returns 404 for unknown sessions', async () => {
    const { app, post } = setup();
    for (const response of [
      await app.request('/sessions/missing'),
      await post('/sessions/missing/messages', '{"text":"hi"}'),
      await post('/sessions/missing/stop', '{}'),
      await post('/sessions/missing/interrupt', '{}'),
    ]) {
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: 'Not found' });
    }
  });

  it('accepts a message with 202 and serves its events, honouring afterSeq', async () => {
    const { app, post } = setup();
    const session = await createSession(post);
    const response = await post(`/sessions/${session.id}/messages`, '{"text":"hi"}');
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ accepted: true });
    const events = async (query = '') =>
      (await (await app.request(`/sessions/${session.id}/events${query}`)).json()) as StoredEvent[];
    await waitFor(async () => (await events()).some((e) => e.body.type === 'final'));
    const all = await events();
    expect(all[0]?.body).toEqual({ type: 'user_message', text: 'hi' });
    expect((await events('?afterSeq=2')).map((e) => e.seq)).toEqual(all.slice(2).map((e) => e.seq));
    expect(await events('?afterSeq=nonsense')).toEqual(all);
  });

  it('stops a session', async () => {
    const { app, post } = setup();
    const session = await createSession(post);
    await post(`/sessions/${session.id}/messages`, '{"text":"hi"}');
    const response = await post(`/sessions/${session.id}/stop`, '{}');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ stopped: true });
    expect((await app.request(`/sessions/${session.id}`)).status).toBe(200);
  });

  it('interrupts a running turn, which ends as interrupted and leaves the session idle', async () => {
    const { app, post } = setup(20);
    const session = await createSession(post);
    await post(`/sessions/${session.id}/messages`, '{"text":"hi"}');
    const current = async () => (await (await app.request(`/sessions/${session.id}`)).json()) as Session;
    await waitFor(async () => (await current()).status === 'working');
    const response = await post(`/sessions/${session.id}/interrupt`, '{}');
    expect(await response.json()).toEqual({ interrupted: true });
    const events = async () => (await (await app.request(`/sessions/${session.id}/events`)).json()) as StoredEvent[];
    await waitFor(async () => (await events()).some((e) => e.body.type === 'final'));
    expect((await events()).map((e) => e.body).filter((b) => b.type === 'final')).toEqual([
      { type: 'final', result: 'interrupted', durationMs: 0 },
    ]);
    await waitFor(async () => (await current()).status === 'idle');
  });

  it('logs a send that fails after the request was accepted', async () => {
    const db = openDb(':memory:');
    const failing = { ...createFakeEngine(), start: () => Promise.reject(new Error('no engine')) };
    const registry = new SupervisorRegistry(db, failing, { onEvents: () => {}, onSession: () => {} });
    const app = apiRoutes({
      db,
      registry,
      health: { ok: true, version: 'test', engine: 'fake', authMode: 'oauth', pid: 1 },
      defaultCwd: '/tmp/iw-routes-test',
      nodesRoot: '/tmp/iw-routes-test-nodes',
      home: '/tmp/iw-home',
      onSessionCreated: () => {},
      fork: async (id) => `${id}-fork`,
      killTerminal: () => {},
      git: async () => '',
    });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const post = (path: string, body: string) =>
      app.request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
    const session = (await (await post('/sessions', '{"title":"x"}')).json()) as Session;
    expect((await post(`/sessions/${session.id}/messages`, '{"text":"hi"}')).status).toBe(202);
    await waitFor(async () => errors.mock.calls.length > 0);
    expect(errors).toHaveBeenCalledWith('send failed', expect.objectContaining({ message: 'no engine' }));
    errors.mockRestore();
  });
});

describe('branching routes', () => {
  /** A session that has finished a turn, so it has an engine conversation to fork. */
  async function ready(s: ReturnType<typeof setup>, fields: Partial<Session> = {}) {
    const session = await createSession(s.post);
    updateSession(s.db, session.id, { engineSessionId: 'e1', status: 'ready_for_review', ...fields });
    appendEvents(s.db, session.id, { bodies: [{ type: 'user_message', text: 'hi' }] });
    return session;
  }
  const json = async <T>(response: Response | Promise<Response>) => (await (await response).json()) as T;

  it('branches a session into a child with its history and the forked conversation', async () => {
    const s = setup();
    const parent = await ready(s);
    const response = await s.post(`/sessions/${parent.id}/branch`, '{}');
    expect(response.status).toBe(201);
    const branch = (await response.json()) as Session;
    expect(branch).toMatchObject({
      title: 'one (branch)',
      kind: 'branch',
      parentId: parent.id,
      engineSessionId: 'e1-fork',
      engine: 'fake',
    });
    expect(s.created.at(-1)).toEqual(branch);
    const events = await json<StoredEvent[]>(s.app.request(`/sessions/${branch.id}/events`));
    expect(events.map((e) => e.body)).toEqual([{ type: 'user_message', text: 'hi' }]);
  });

  it('names a temporary branch an aside, or uses the title given', async () => {
    const s = setup();
    const parent = await ready(s);
    expect(await json(s.post(`/sessions/${parent.id}/branch`, '{"temporary":true}'))).toMatchObject({
      title: 'one (aside)',
      kind: 'temp',
    });
    expect(await json(s.post(`/sessions/${parent.id}/branch`, '{"title":" Try B "}'))).toMatchObject({
      title: 'Try B',
      kind: 'branch',
    });
    const blank = await s.post(`/sessions/${parent.id}/branch`, '{"title":"  "}');
    expect(blank.status).toBe(400);
    expect(((await blank.json()) as { error: string }).error).toContain('too_small');
    expect((await s.post(`/sessions/${parent.id}/branch`, 'not json')).status).toBe(201);
  });

  it('refuses to branch what cannot be forked', async () => {
    const s = setup();
    const error = async (id: string) => {
      const response = await s.post(`/sessions/${id}/branch`, '{}');
      return [response.status, ((await response.json()) as { error: string }).error];
    };
    expect(await error('nope')).toEqual([404, 'Not found']);
    const fresh = await createSession(s.post);
    expect(await error(fresh.id)).toEqual([409, 'Nothing to branch yet: send a message first']);
    for (const status of ['working', 'needs_input'] as const) {
      const busy = await ready(s, { status });
      expect(await error(busy.id)).toEqual([409, 'Wait for the turn to end, or stop it, before branching']);
    }
    const other = await ready(s, { engine: 'claude-sdk' });
    expect(await error(other.id)).toEqual([409, 'This session ran on another engine (claude-sdk)']);
    const archived = await ready(s, { archivedAt: 'then' });
    expect(await error(archived.id)).toEqual([409, 'This session is archived']);
    expect(s.created.filter((c) => c.kind === 'branch' || c.kind === 'temp')).toEqual([]);
  });

  it('holds messages to a session and a second branch while it is being forked', async () => {
    let finish: (id: string) => void = () => {};
    const s = setup(0, () => new Promise<string>((resolve) => (finish = resolve)));
    const parent = await ready(s);
    const branching = s.post(`/sessions/${parent.id}/branch`, '{}');
    await new Promise((resolve) => setTimeout(resolve, 0));
    const send = await s.post(`/sessions/${parent.id}/messages`, '{"text":"hi"}');
    expect([send.status, await send.json()]).toEqual([
      409,
      { error: 'Branching this session; send again in a moment' },
    ]);
    const again = await s.post(`/sessions/${parent.id}/branch`, '{}');
    expect([again.status, await again.json()]).toEqual([409, { error: 'This session is already being branched' }]);
    finish('forked');
    expect((await branching).status).toBe(201);
    expect((await s.post(`/sessions/${parent.id}/messages`, '{"text":"hi"}')).status).toBe(202);
  });

  it('reports a fork the engine could not make', async () => {
    const s = setup(0, () => Promise.reject(new Error('no transcript')));
    const parent = await ready(s);
    const response = await s.post(`/sessions/${parent.id}/branch`, '{}');
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: 'Could not fork the conversation: no transcript' });
    // The session isn't left looking busy.
    expect((await s.post(`/sessions/${parent.id}/messages`, '{"text":"hi"}')).status).toBe(202);
  });

  it('keeps a temporary branch, and only those', async () => {
    const s = setup();
    const parent = await ready(s);
    const temp = await json<Session>(s.post(`/sessions/${parent.id}/branch`, '{"temporary":true}'));
    expect(await json(s.post(`/sessions/${temp.id}/keep`, ''))).toMatchObject({ id: temp.id, kind: 'branch' });
    expect(s.created.at(-1)).toMatchObject({ id: temp.id, kind: 'branch' });
    const refused = await s.post(`/sessions/${temp.id}/keep`, '');
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({ error: 'Only a temporary branch can be kept' });
    const missing = await s.post('/sessions/nope/keep', '');
    expect([missing.status, await missing.json()]).toEqual([404, { error: 'Not found' }]);
  });

  it('archives a session with its branches, stops them, and refuses new messages', async () => {
    const s = setup();
    const retired: string[] = [];
    vi.spyOn(SupervisorRegistry.prototype, 'retire').mockImplementation(async (id) => {
      retired.push(id);
    });
    const parent = await ready(s);
    const branch = await json<Session>(s.post(`/sessions/${parent.id}/branch`, '{}'));
    const archived = await json<Session[]>(s.post(`/sessions/${parent.id}/archive`, ''));
    expect(archived.map((a) => [a.id, typeof a.archivedAt])).toEqual([
      [parent.id, 'string'],
      [branch.id, 'string'],
    ]);
    expect(s.created.slice(-2).map((c) => [c.id, typeof c.archivedAt])).toEqual([
      [parent.id, 'string'],
      [branch.id, 'string'],
    ]);
    expect(retired).toEqual([parent.id, branch.id]);
    const refused = await s.post(`/sessions/${branch.id}/messages`, '{"text":"hi"}');
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: 'This session is archived' });
    vi.restoreAllMocks();
    const missing = await s.post('/sessions/nope/archive', '');
    expect([missing.status, await missing.json()]).toEqual([404, { error: 'Not found' }]);
  });

  it('restores a session with its branches, but not a branch whose parent is archived', async () => {
    const s = setup();
    const parent = await ready(s);
    const branch = await json<Session>(s.post(`/sessions/${parent.id}/branch`, '{}'));
    await s.post(`/sessions/${parent.id}/archive`, '');
    const blocked = await s.post(`/sessions/${branch.id}/unarchive`, '');
    expect(blocked.status).toBe(409);
    expect(await blocked.json()).toEqual({ error: 'Restore the session it sits under first' });
    const restored = await json<Session[]>(s.post(`/sessions/${parent.id}/unarchive`, ''));
    expect(restored.map((r) => [r.id, r.archivedAt])).toEqual([
      [parent.id, null],
      [branch.id, null],
    ]);
    expect(s.created.slice(-2).map((c) => c.archivedAt)).toEqual([null, null]);
    const missing = await s.post('/sessions/nope/unarchive', '');
    expect([missing.status, await missing.json()]).toEqual([404, { error: 'Not found' }]);
    expect((await s.post(`/sessions/${branch.id}/messages`, '{"text":"hi"}')).status).toBe(202);
  });
});

describe('terminal sessions', () => {
  it('creates a terminal: a shell session, not an engine one', async () => {
    const s = setup();
    const response = await s.post('/sessions', '{"title":"shell","kind":"terminal"}');
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ kind: 'terminal', engine: 'shell', status: 'idle' });
    expect(await (await s.post('/sessions', '{"title":"claude"}')).json()).toMatchObject({
      kind: 'main',
      engine: 'fake',
    });
    expect((await s.post('/sessions', '{"title":"x","kind":"branch"}')).status).toBe(400);
  });

  it('starts a terminal at home, or the folder from Settings, never in the initiative folder', async () => {
    const s = setup();
    const first = (await (await s.post('/sessions', '{"title":"a","kind":"terminal"}')).json()) as Session;
    expect(first.cwd).toBe('/tmp/iw-home');
    // A folder that isn't there (Settings checks on save; it may be deleted since) is not created.
    const gone = join(tmpdir(), `iw-gone-${randomUUID()}`);
    setTerminalStartFolder(s.db, gone);
    const second = (await (await s.post('/sessions', '{"title":"b","kind":"terminal"}')).json()) as Session;
    expect(second.cwd).toBe(gone);
    expect(existsSync(gone)).toBe(false);
    const claude = (await (await s.post('/sessions', '{"title":"c"}')).json()) as Session;
    expect(claude.cwd).toBe('/tmp/iw-routes-test');
  });

  it('refuses messages and branching for a terminal', async () => {
    const s = setup();
    const terminal = (await (await s.post('/sessions', '{"title":"shell","kind":"terminal"}')).json()) as Session;
    updateSession(s.db, terminal.id, { engineSessionId: 'x' });
    const message = await s.post(`/sessions/${terminal.id}/messages`, '{"text":"ls"}');
    expect([message.status, await message.json()]).toEqual([
      400,
      { error: 'This is a terminal: type into it instead' },
    ]);
    const branch = await s.post(`/sessions/${terminal.id}/branch`, '{}');
    expect([branch.status, await branch.json()]).toEqual([409, { error: 'A terminal cannot be branched' }]);
  });

  it('ends the shell when a session is stopped or archived', async () => {
    const s = setup();
    const terminal = (await (await s.post('/sessions', '{"title":"shell","kind":"terminal"}')).json()) as Session;
    await s.post(`/sessions/${terminal.id}/stop`, '');
    await s.post(`/sessions/${terminal.id}/archive`, '');
    expect(s.killed).toEqual([terminal.id, terminal.id]);
  });
});

describe('session git', () => {
  it("reads the branch in the session's folder", async () => {
    const calls: [string[], string][] = [];
    const s = setup(0, undefined, async (args, cwd) => {
      calls.push([args, cwd]);
      return 'feature/x\n';
    });
    const session = await createSession(s.post);
    const response = await s.app.request(`/sessions/${session.id}/git`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ branch: 'feature/x', detachedAt: null });
    expect(calls).toEqual([[['symbolic-ref', '--short', '-q', 'HEAD'], '/tmp/iw-routes-test']]);
  });

  it('is 404 for an unknown session', async () => {
    expect((await setup().app.request('/sessions/nope/git')).status).toBe(404);
  });
});
