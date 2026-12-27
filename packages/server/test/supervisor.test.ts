import type { Session, StoredEvent } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { openDb } from '../src/db/open.ts';
import { rawEvents } from '../src/db/schema.ts';
import { createFakeEngine } from '../src/engines/fake.ts';
import type { EngineAdapter, EngineBatch, SessionSpec } from '../src/engines/types.ts';
import { listEvents } from '../src/store/events.ts';
import { createSession, getSession, updateSession } from '../src/store/sessions.ts';
import { SupervisorRegistry } from '../src/supervisor/session-supervisor.ts';

describe('SessionSupervisor with the fake engine', () => {
  it('stores a full turn in order and ends ready for review', async () => {
    const db = openDb(':memory:');
    createSession(db, { id: 's1', engine: 'fake', title: 'one', cwd: '/tmp' });
    const seen: StoredEvent[] = [];
    const statuses: Session['status'][] = [];
    const owners = new Set<string>();
    const registry = new SupervisorRegistry(db, createFakeEngine(), {
      onEvents: (events, session) => {
        seen.push(...events);
        owners.add(session.id);
      },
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
      'context',
    ]);
    // Listeners get the session with its events, so they needn't look it up again.
    expect([...owners]).toEqual(['s1']);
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

  it('stops a process that finishes starting after the session was stopped', async () => {
    const db = openDb(':memory:');
    createSession(db, { id: 's1', engine: 'fake', title: 'one', cwd: '/tmp' });
    const base = createFakeEngine();
    let release: () => void = () => {};
    const stopped: string[] = [];
    const engine = {
      ...base,
      start: async (...args: Parameters<typeof base.start>) => {
        await new Promise<void>((resolve) => (release = resolve));
        const session = await base.start(...args);
        return {
          ...session,
          stop: async () => {
            stopped.push('late');
          },
        };
      },
    };
    const registry = new SupervisorRegistry(db, engine, { onEvents: () => {}, onSession: () => {} });
    const sending = registry.get('s1')?.send('hello');
    await new Promise((resolve) => setTimeout(resolve, 0));
    await registry.retire('s1');
    release();
    await expect(sending).rejects.toThrow('The session was stopped while its engine was starting');
    expect(stopped).toEqual(['late']);
    // No turn ran in the unwanted process.
    expect(listEvents(db, 's1').some((e) => e.body.type === 'text' || e.body.type === 'final')).toBe(false);
  });

  it('passes answers to the running process, and refuses when none is running', async () => {
    const db = openDb(':memory:');
    createSession(db, { id: 's1', engine: 'fake', title: 'one', cwd: '/tmp' });
    const registry = new SupervisorRegistry(db, createFakeEngine(), {
      onEvents: (events) => {
        if (events.some((e) => e.body.type === 'permission')) {
          void registry.get('s1')?.answer('ask-1', { kind: 'permission', decision: 'allow' });
        }
      },
      onSession: () => {},
    });
    await expect(registry.get('s1')?.answer('x', { kind: 'permission', decision: 'allow' })).rejects.toThrow(
      'The session is not running',
    );
    await registry.get('s1')?.send('go [ask]');
    expect(listEvents(db, 's1').some((e) => e.body.type === 'text' && e.body.text === 'You said: go [ask]')).toBe(true);
  });

  it('retires a session: stops its process and starts afresh next time', async () => {
    const db = openDb(':memory:');
    createSession(db, { id: 's1', engine: 'fake', title: 'one', cwd: '/tmp' });
    const base = createFakeEngine();
    let stops = 0;
    const engine = {
      ...base,
      start: async (...args: Parameters<typeof base.start>) => {
        const session = await base.start(...args);
        return {
          ...session,
          stop: async () => {
            stops += 1;
          },
        };
      },
    };
    const registry = new SupervisorRegistry(db, engine, { onEvents: () => {}, onSession: () => {} });
    const first = registry.get('s1');
    await first?.send('hello');
    await registry.retire('s1');
    expect(stops).toBe(1);
    expect(registry.get('s1')).not.toBe(first);
    await registry.retire('never-started');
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

describe('SupervisorRegistry and recording', () => {
  /** An engine that emits whatever batches the test gives it, and records the specs it was started with. */
  function scriptedEngine() {
    const specs: SessionSpec[] = [];
    let onBatch: ((batch: EngineBatch) => void) | undefined;
    const stops: string[] = [];
    const engine: EngineAdapter = {
      id: 'fake',
      account: createFakeEngine().account,
      fork: async (id) => `${id}-fork`,
      complete: async () => '',
      history: async () => [],
      cli: { file: 'cli', args: [], unsetEnv: [] },
      cliArgs: async () => [],
      async start(spec, emit) {
        specs.push(spec);
        onBatch = emit;
        return {
          engineSessionId: `fake-${spec.sessionId}`,
          async send() {},
          async interrupt() {},
          async answer() {},
          async setPermissionMode() {},
          async stop() {
            stops.push(spec.sessionId);
          },
        };
      },
    };
    return { engine, specs, stops, emit: (batch: EngineBatch) => onBatch?.(batch) };
  }

  function setup() {
    const db = openDb(':memory:');
    createSession(db, { id: 's1', engine: 'fake', title: 'one', cwd: '/work' });
    const scripted = scriptedEngine();
    const seen: StoredEvent[][] = [];
    const sessions: Session[] = [];
    const registry = new SupervisorRegistry(db, scripted.engine, {
      onEvents: (events) => seen.push(events),
      onSession: (session) => sessions.push(session),
    });
    return { db, registry, seen, sessions, ...scripted };
  }

  it('returns the same supervisor for a session every time', () => {
    const { registry } = setup();
    expect(registry.get('s1')).toBe(registry.get('s1'));
  });

  it('starts a new session in its cwd with the default permission mode and no resume', async () => {
    const { registry, specs } = setup();
    await registry.get('s1')?.send('hi');
    expect(specs).toEqual([{ sessionId: 's1', cwd: '/work', additionalDirectories: [], permissionMode: 'default' }]);
  });

  it('starts the engine once and reuses it for later messages', async () => {
    const { registry, specs } = setup();
    const supervisor = registry.get('s1');
    await supervisor?.send('one');
    await supervisor?.send('two');
    expect(specs).toHaveLength(1);
  });

  it('resumes the stored engine session', async () => {
    const { db, registry, specs } = setup();
    updateSession(db, 's1', { engineSessionId: 'fake-s1' });
    await registry.get('s1')?.send('hi');
    expect(specs[0]?.resume).toEqual({ engineSessionId: 'fake-s1' });
  });

  it('stores raw messages, announces only real events, and announces a session only when it changes', async () => {
    const { db, registry, seen, sessions, emit } = setup();
    await registry.get('s1')?.send('hi');
    const before = { seen: seen.length, sessions: sessions.length };
    emit({ raw: { kind: 'noise' }, bodies: [] });
    expect(seen).toHaveLength(before.seen);
    emit({ raw: { kind: 'text' }, bodies: [{ type: 'text', messageId: 'm', text: 'x', fromSubagent: false }] });
    expect(sessions).toHaveLength(before.sessions);
    emit({ raw: { kind: 'running' }, bodies: [{ type: 'status', status: 'running' }] });
    expect(sessions.at(-1)?.status).toBe('working');
    const raw = db.select().from(rawEvents).all();
    expect(raw.map((r) => JSON.parse(r.rawJson))).toEqual(
      expect.arrayContaining([{ kind: 'noise' }, { kind: 'text' }]),
    );
    expect(raw.every((r) => r.engine === 'fake')).toBe(true);
  });

  it('stopAll stops every running session', async () => {
    const { db, registry, stops } = setup();
    createSession(db, { id: 's2', engine: 'fake', title: 'two', cwd: '/work' });
    await registry.get('s1')?.send('hi');
    await registry.get('s2')?.send('hi');
    await registry.stopAll();
    expect(stops.sort()).toEqual(['s1', 's2']);
  });

  it('retries starting the engine after a failed start', async () => {
    const { registry, engine, specs } = setup();
    const start = engine.start;
    engine.start = () => {
      engine.start = start;
      return Promise.reject(new Error('busy'));
    };
    const supervisor = registry.get('s1');
    await expect(supervisor?.send('one')).rejects.toThrow('busy');
    await supervisor?.send('two');
    expect(specs).toHaveLength(1);
  });

  it('stopping a session that never started is a no-op', async () => {
    const { registry, stops } = setup();
    await registry.get('s1')?.stop();
    expect(stops).toEqual([]);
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

  it('ignores what a replaced process says late, such as its own "stopped"', async () => {
    const db = openDb(':memory:');
    createSession(db, { id: 's1', engine: 'fake', title: 'one', cwd: '/tmp' });
    const base = createFakeEngine();
    const ends: (() => void)[] = [];
    const engine = {
      ...base,
      start: async (spec: Parameters<typeof base.start>[0], onBatch: Parameters<typeof base.start>[1]) => {
        const session = await base.start(spec, onBatch);
        ends.push(() => onBatch({ raw: { late: true }, bodies: [{ type: 'status', status: 'stopped' }] }));
        // stop() ends the old process without it saying so yet: its "stopped" comes later.
        return { ...session, stop: async () => {} };
      },
    };
    const registry = new SupervisorRegistry(db, engine, { onEvents: () => {}, onSession: () => {} });
    const supervisor = registry.get('s1');
    await supervisor?.send('one');
    await supervisor?.stop();
    await supervisor?.send('two');
    const before = listEvents(db, 's1').length;
    ends[0]?.();
    expect(listEvents(db, 's1')).toHaveLength(before);
    ends[1]?.();
    expect(listEvents(db, 's1').at(-1)?.body).toEqual({ type: 'status', status: 'stopped' });
  });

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
