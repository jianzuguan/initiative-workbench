import type { Session, StoredEvent } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { openDb } from '../src/db/open.ts';
import { createFakeEngine } from '../src/engines/fake.ts';
import { listEvents } from '../src/store/events.ts';
import { createSession, getSession, updateSession } from '../src/store/sessions.ts';
import { SupervisorRegistry } from '../src/supervisor/session-supervisor.ts';

describe('SessionSupervisor with the fake engine', () => {
  it('stores a full turn in order and ends ready for review', async () => {
    const db = openDb(':memory:');
    createSession(db, { id: 's1', engine: 'fake', title: 'one', cwd: '/tmp' });
    const seen: StoredEvent[] = [];
    const statuses: Session['status'][] = [];
    const registry = new SupervisorRegistry(db, createFakeEngine(), {
      onEvents: (events) => seen.push(...events),
      onSession: (session) => statuses.push(session.status),
    });

    await registry.get('s1')?.send('hello');

    const types = listEvents(db, 's1').map((e) => e.body.type);
    expect(types).toEqual([
      'user_message',
      'status',
      'status',
      'text',
      'tool_call',
      'tool_result',
      'text',
      'final',
      'status',
    ]);
    expect(seen.map((e) => e.seq)).toEqual(types.map((_, i) => i + 1));
    expect(statuses).toContain('working');
    expect(getSession(db, 's1')).toMatchObject({ status: 'ready_for_review', engineSessionId: 'fake-s1' });
  });

  it('returns undefined for unknown sessions', () => {
    const registry = new SupervisorRegistry(openDb(':memory:'), createFakeEngine(), {
      onEvents: () => {},
      onSession: () => {},
    });
    expect(registry.get('missing')).toBeUndefined();
  });
});

describe('SessionSupervisor stop and start', () => {
  function setup(engine = createFakeEngine()) {
    const db = openDb(':memory:');
    createSession(db, { id: 's1', engine: 'fake', title: 'one', cwd: '/tmp' });
    const registry = new SupervisorRegistry(db, engine, { onEvents: () => {}, onSession: () => {} });
    return { db, supervisor: registry.get('s1') };
  }

  it('marks a session stopped when stopped mid-turn', async () => {
    const { db, supervisor } = setup(createFakeEngine({ delayMs: 20 }));
    const sending = supervisor?.send('hello');
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(getSession(db, 's1')?.status).toBe('working');
    await supervisor?.stop();
    expect(getSession(db, 's1')?.status).toBe('stopped');
    await sending;
  });

  it('leaves an idle session status alone when stopped', async () => {
    const { db, supervisor } = setup();
    await supervisor?.send('hello');
    await supervisor?.stop();
    expect(getSession(db, 's1')?.status).toBe('ready_for_review');
  });

  it('starts the engine only once for concurrent sends', async () => {
    const engine = createFakeEngine();
    let starts = 0;
    const counting = {
      ...engine,
      start: (...args: Parameters<typeof engine.start>) => {
        starts++;
        return engine.start(...args);
      },
    };
    const { supervisor } = setup(counting);
    await Promise.all([supervisor?.send('a'), supervisor?.send('b')]);
    expect(starts).toBe(1);
  });
});

describe('SessionSupervisor engine ids', () => {
  /** The fake engine, recording each spec it was started with and letting a test end the process. */
  function recordingEngine() {
    const base = createFakeEngine();
    const specs: Parameters<typeof base.start>[0][] = [];
    let end: (() => void) | undefined;
    const engine = {
      ...base,
      start: async (spec: Parameters<typeof base.start>[0], onBatch: Parameters<typeof base.start>[1]) => {
        specs.push(spec);
        end = () => onBatch({ raw: { ended: true }, bodies: [{ type: 'status', status: 'stopped' }] });
        return base.start(spec, onBatch);
      },
    };
    return { engine, specs, end: () => end?.() };
  }

  it('does not resume a conversation written by another engine', async () => {
    const db = openDb(':memory:');
    createSession(db, { id: 's1', engine: 'claude-sdk', title: 'old', cwd: '/tmp' });
    updateSession(db, 's1', { engineSessionId: 'sdk-uuid' });
    const { engine, specs } = recordingEngine();
    const registry = new SupervisorRegistry(db, engine, { onEvents: () => {}, onSession: () => {} });
    await registry.get('s1')?.send('hello');
    expect(specs[0]?.resume).toBeUndefined();
    expect(getSession(db, 's1')).toMatchObject({ engine: 'fake', engineSessionId: 'fake-s1' });
  });

  it('resumes its own conversation', async () => {
    const db = openDb(':memory:');
    createSession(db, { id: 's1', engine: 'fake', title: 'old', cwd: '/tmp' });
    updateSession(db, 's1', { engineSessionId: 'fake-s1' });
    const { engine, specs } = recordingEngine();
    const registry = new SupervisorRegistry(db, engine, { onEvents: () => {}, onSession: () => {} });
    await registry.get('s1')?.send('hello');
    expect(specs[0]?.resume).toEqual({ engineSessionId: 'fake-s1' });
  });

  it('saves the engine id only after a turn finishes', async () => {
    const db = openDb(':memory:');
    createSession(db, { id: 's1', engine: 'fake', title: 'new', cwd: '/tmp' });
    const base = createFakeEngine();
    const failing = {
      ...base,
      start: async (spec: Parameters<typeof base.start>[0], onBatch: Parameters<typeof base.start>[1]) => {
        const session = await base.start(spec, onBatch);
        return { ...session, send: async () => onBatch({ raw: {}, bodies: [{ type: 'status', status: 'stopped' }] }) };
      },
    };
    const registry = new SupervisorRegistry(db, failing, { onEvents: () => {}, onSession: () => {} });
    await registry.get('s1')?.send('hello');
    expect(getSession(db, 's1')?.engineSessionId).toBeNull();
  });

  it('starts a new engine process after the old one ended', async () => {
    const db = openDb(':memory:');
    createSession(db, { id: 's1', engine: 'fake', title: 'one', cwd: '/tmp' });
    const { engine, specs, end } = recordingEngine();
    const supervisor = new SupervisorRegistry(db, engine, { onEvents: () => {}, onSession: () => {} }).get('s1');
    await supervisor?.send('first');
    end();
    await supervisor?.send('second');
    expect(specs).toHaveLength(2);
    expect(specs[1]?.resume).toEqual({ engineSessionId: 'fake-s1' });
  });
});
