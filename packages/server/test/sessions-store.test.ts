import { describe, expect, it } from 'vitest';
import { openDb } from '../src/db/open.ts';
import { createSession, getSession, markInterruptedSessions, updateSession } from '../src/store/sessions.ts';

describe('sessions store', () => {
  it('marks only mid-turn sessions as stopped on boot', () => {
    const db = openDb(':memory:');
    const statuses = ['idle', 'working', 'needs_input', 'ready_for_review', 'failed'] as const;
    for (const status of statuses) {
      createSession(db, { id: status, engine: 'fake', title: status, cwd: '/tmp' });
      updateSession(db, status, { status });
    }
    markInterruptedSessions(db);
    expect(statuses.map((id) => getSession(db, id)?.status)).toEqual([
      'idle',
      'stopped',
      'stopped',
      'ready_for_review',
      'failed',
    ]);
  });
});
