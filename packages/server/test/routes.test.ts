import type { Session, StoredEvent } from '@iw/shared';
import { describe, expect, it, vi } from 'vitest';
import { openDb } from '../src/db/open.ts';
import { createFakeEngine } from '../src/engines/fake.ts';
import { apiRoutes } from '../src/http/routes.ts';
import { SupervisorRegistry } from '../src/supervisor/session-supervisor.ts';

function setup(delayMs = 0) {
  const db = openDb(':memory:');
  const created: Session[] = [];
  const registry = new SupervisorRegistry(db, createFakeEngine({ delayMs }), {
    onEvents: () => {},
    onSession: () => {},
  });
  const app = apiRoutes({
    db,
    registry,
    health: { ok: true, version: 'test', engine: 'fake', authMode: 'oauth' },
    defaultCwd: '/tmp/iw-routes-test',
    onSessionCreated: (session) => created.push(session),
  });
  const post = (path: string, body: string) =>
    app.request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
  return { app, post, created };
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
      health: { ok: true, version: 'test', engine: 'fake', authMode: 'oauth' },
      defaultCwd: '/tmp/iw-routes-test',
      onSessionCreated: () => {},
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
