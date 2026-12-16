import type { EngineEventBody, Session } from '@iw/shared';
import { describe, expect, it, vi } from 'vitest';
import { openDb } from '../src/db/open.ts';
import type { EngineAdapter, EngineBatch } from '../src/engines/types.ts';
import { listEvents } from '../src/store/events.ts';
import { createSession, getSession } from '../src/store/sessions.ts';
import { SupervisorRegistry } from '../src/supervisor/session-supervisor.ts';

/** An engine the test drives by hand: it emits batches and drafts when told to, and counts interrupts and stops. */
function handEngine() {
  let batch: ((b: EngineBatch) => void) | undefined;
  let draft: ((text: string) => void) | undefined;
  const calls = { interrupt: 0, stop: 0 };
  const engine: EngineAdapter = {
    id: 'fake',
    async start(spec, onBatch, onDraft) {
      batch = onBatch;
      draft = onDraft;
      return {
        engineSessionId: `fake-${spec.sessionId}`,
        async send() {
          onBatch({ raw: { send: true }, bodies: [{ type: 'status', status: 'running' }] });
        },
        async interrupt() {
          calls.interrupt += 1;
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
    emit: (...bodies: EngineEventBody[]) => batch?.({ raw: {}, bodies }),
    type: (text: string) => draft?.(text),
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
});
