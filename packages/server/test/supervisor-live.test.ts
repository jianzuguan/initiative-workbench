import type { EngineEventBody, Session } from '@iw/shared';
import { describe, expect, it, vi } from 'vitest';
import { openDb } from '../src/db/open.ts';
import { createFakeEngine } from '../src/engines/fake.ts';
import type { EngineAdapter, EngineBatch } from '../src/engines/types.ts';
import { listEvents } from '../src/store/events.ts';
import { createSession, getSession } from '../src/store/sessions.ts';
import { SupervisorRegistry } from '../src/supervisor/session-supervisor.ts';

/** An engine the test drives by hand: it emits batches and drafts when told to, and counts interrupts and stops. */
function handEngine() {
  const batches: ((b: EngineBatch) => void)[] = [];
  let draft: ((text: string) => void) | undefined;
  const calls = { interrupt: 0, stop: 0, starts: 0 };
  let failInterrupt = false;
  const engine: EngineAdapter = {
    id: 'fake',
    account: createFakeEngine().account,
    fork: async (id) => `${id}-fork`,
    complete: async () => '',
    history: async () => [],
    cli: { file: 'cli', args: [], unsetEnv: [] },
    cliArgs: async () => [],
    async start(spec, onBatch, onDraft) {
      batches.push(onBatch);
      calls.starts += 1;
      draft = onDraft;
      return {
        engineSessionId: `fake-${spec.sessionId}`,
        async send() {
          onBatch({ raw: { send: true }, bodies: [{ type: 'status', status: 'running' }] });
        },
        async interrupt() {
          calls.interrupt += 1;
          if (failInterrupt) throw new Error('process is dying');
        },
        async answer() {},
        async setPermissionMode() {},
        async stop() {
          calls.stop += 1;
          onBatch({ raw: { ended: true }, bodies: [{ type: 'status', status: 'stopped' }] });
        },
      };
    },
  };
  return {
    engine,
    calls,
    emit: (...bodies: EngineEventBody[]) => batches.at(-1)?.({ raw: {}, bodies }),
    emitFrom: (start: number, ...bodies: EngineEventBody[]) => batches[start]?.({ raw: {}, bodies }),
    type: (text: string) => draft?.(text),
    failInterrupts: () => {
      failInterrupt = true;
    },
  };
}

function setup(interruptGraceMs = 1000) {
  const db = openDb(':memory:');
  createSession(db, { id: 's1', engine: 'fake', title: 'one', cwd: '/work' });
  const hand = handEngine();
  const drafts: [string, string][] = [];
  const sessions: Session[] = [];
  const registry = new SupervisorRegistry(
    db,
    hand.engine,
    {
      onEvents: () => {},
      onSession: (session) => sessions.push(session),
      onDraft: (sessionId, text) => drafts.push([sessionId, text]),
    },
    { interruptGraceMs },
  );
  const supervisor = registry.get('s1');
  if (!supervisor) throw new Error('no supervisor');
  return { db, supervisor, drafts, sessions, ...hand };
}

describe('live draft', () => {
  it('passes typed text on and clears it when the finished text arrives', async () => {
    const { supervisor, drafts, emit, type } = setup();
    await supervisor.send('hi');
    type('Hel');
    type('Hello');
    type('Hello');
    emit({ type: 'text', messageId: 'm', text: 'Hello', fromSubagent: false });
    expect(drafts).toEqual([
      ['s1', 'Hel'],
      ['s1', 'Hello'],
      ['s1', ''],
    ]);
  });

  it('keeps the draft through subagent text and other events, and clears it when the turn ends', async () => {
    const { supervisor, drafts, emit, type } = setup();
    await supervisor.send('hi');
    type('Working');
    emit({ type: 'text', messageId: 'sub', text: 'sub', fromSubagent: true });
    emit({ type: 'status', status: 'running' });
    emit({ type: 'tool_call', toolUseId: 't', name: 'Read', input: {}, fromSubagent: false });
    expect(drafts.at(-1)).toEqual(['s1', 'Working']);
    emit({ type: 'final', result: 'success' });
    expect(drafts.at(-1)).toEqual(['s1', '']);
    type('Again');
    emit({ type: 'status', status: 'stopped' });
    expect(drafts.at(-1)).toEqual(['s1', '']);
  });

  it('never stores drafts', async () => {
    const { db, supervisor, type } = setup();
    await supervisor.send('hi');
    const before = listEvents(db, 's1', 0).length;
    type('Hello');
    expect(listEvents(db, 's1', 0)).toHaveLength(before);
  });
});

describe('interrupt', () => {
  it('does nothing when no turn is running', async () => {
    const { supervisor, calls, emit } = setup();
    await supervisor.interrupt();
    await supervisor.send('hi');
    emit({ type: 'final', result: 'success' });
    await supervisor.interrupt();
    expect(calls.interrupt).toBe(0);
  });

  it('asks the engine to stop the turn and keeps the process when the turn ends in time', async () => {
    vi.useFakeTimers();
    try {
      const { db, supervisor, calls, emit } = setup(1000);
      await supervisor.send('hi');
      await supervisor.interrupt();
      expect(calls.interrupt).toBe(1);
      emit({ type: 'final', result: 'interrupted' });
      await vi.advanceTimersByTimeAsync(1000);
      expect(calls.stop).toBe(0);
      expect(getSession(db, 's1')?.status).toBe('idle');
    } finally {
      vi.useRealTimers();
    }
  });

  it('closes the process and records the turn as interrupted when the turn does not end in time', async () => {
    vi.useFakeTimers();
    try {
      const { db, supervisor, calls } = setup(1000);
      await supervisor.send('hi');
      await supervisor.interrupt();
      await vi.advanceTimersByTimeAsync(999);
      expect(calls.stop).toBe(0);
      await vi.advanceTimersByTimeAsync(1);
      expect(calls.stop).toBe(1);
      const bodies = listEvents(db, 's1', 0).map((e) => e.body);
      expect(bodies).toContainEqual({ type: 'final', result: 'interrupted' });
      expect(getSession(db, 's1')?.status).toBe('idle');
    } finally {
      vi.useRealTimers();
    }
  });

  it('also stops a turn that is waiting for an answer', async () => {
    vi.useFakeTimers();
    try {
      const { supervisor, calls, emit } = setup(10);
      await supervisor.send('hi');
      emit({ type: 'status', status: 'requires_action' });
      await supervisor.interrupt();
      expect(calls.interrupt).toBe(1);
      await vi.advanceTimersByTimeAsync(10);
      expect(calls.stop).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('defaults to a five second grace period', async () => {
    vi.useFakeTimers();
    try {
      const db = openDb(':memory:');
      createSession(db, { id: 's1', engine: 'fake', title: 'one', cwd: '/work' });
      const hand = handEngine();
      const supervisor = new SupervisorRegistry(db, hand.engine, { onEvents: () => {}, onSession: () => {} }).get('s1');
      await supervisor?.send('hi');
      await supervisor?.interrupt();
      await vi.advanceTimersByTimeAsync(4999);
      expect(hand.calls.stop).toBe(0);
      await vi.advanceTimersByTimeAsync(1);
      expect(hand.calls.stop).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not touch the next turn when the interrupted one ended in time', async () => {
    vi.useFakeTimers();
    try {
      const { db, supervisor, calls, emit } = setup(1000);
      await supervisor.send('one');
      await supervisor.interrupt();
      emit({ type: 'final', result: 'interrupted' });
      await supervisor.send('two');
      await vi.advanceTimersByTimeAsync(1000);
      expect(calls.stop).toBe(0);
      expect(getSession(db, 's1')?.status).toBe('working');
    } finally {
      vi.useRealTimers();
    }
  });

  it('ignores what the closed process says about the turn after the fallback ended it', async () => {
    vi.useFakeTimers();
    try {
      const { db, supervisor, drafts, emit, type } = setup(10);
      await supervisor.send('hi');
      await supervisor.interrupt();
      await vi.advanceTimersByTimeAsync(10);
      emit({ type: 'final', result: 'interrupted' });
      emit({ type: 'error', code: 'engine_failed', message: 'closed', retryable: false });
      type('late');
      const bodies = listEvents(db, 's1', 0).map((e) => e.body);
      expect(bodies.filter((b) => b.type === 'final')).toHaveLength(1);
      expect(bodies.some((b) => b.type === 'error')).toBe(false);
      expect(drafts.some(([, text]) => text === 'late')).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('still ends the turn when the engine fails to interrupt', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { supervisor, calls, failInterrupts } = setup(10);
      await supervisor.send('hi');
      failInterrupts();
      await expect(supervisor.interrupt()).resolves.toBeUndefined();
      await vi.advanceTimersByTimeAsync(10);
      expect(calls.stop).toBe(1);
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
    }
  });

  it('keeps a new process when the old one reports it stopped late', async () => {
    const { db, supervisor, calls, emitFrom } = setup();
    await supervisor.send('one');
    await supervisor.stop();
    await supervisor.send('two');
    emitFrom(0, { type: 'status', status: 'stopped' });
    await supervisor.send('three');
    expect(calls.starts).toBe(2);
    expect(getSession(db, 's1')?.status).toBe('working');
  });
});
