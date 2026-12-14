import type { Session, StoredEvent } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { openDb } from '../src/db/open.ts';
import { createFakeEngine } from '../src/engines/fake.ts';
import { listEvents } from '../src/store/events.ts';
import { createSession, getSession } from '../src/store/sessions.ts';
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
