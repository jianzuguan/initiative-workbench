import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { openDb } from '../src/db/open.ts';
import { events, rawEvents } from '../src/db/schema.ts';
import { answerEvents, appendEvents, lastSeq, listEvents } from '../src/store/events.ts';
import { createSession } from '../src/store/sessions.ts';

function setup() {
  const db = openDb(':memory:');
  createSession(db, { id: 's1', engine: 'fake', title: 'one', cwd: '/tmp' });
  createSession(db, { id: 's2', engine: 'fake', title: 'two', cwd: '/tmp' });
  return db;
}

describe('event store', () => {
  it('assigns gap-free sequence numbers per session', () => {
    const db = setup();
    appendEvents(db, 's1', { bodies: [{ type: 'user_message', text: 'a' }] });
    appendEvents(db, 's2', { bodies: [{ type: 'user_message', text: 'x' }] });
    const stored = appendEvents(db, 's1', {
      bodies: [
        { type: 'status', status: 'running' },
        { type: 'status', status: 'idle' },
      ],
    });
    expect(stored.map((e) => e.seq)).toEqual([2, 3]);
    expect(listEvents(db, 's2').map((e) => e.seq)).toEqual([1]);
  });

  it('links normalized events to the raw message they came from', () => {
    const db = setup();
    appendEvents(db, 's1', {
      raw: { engine: 'fake', json: { kind: 'assistant' } },
      bodies: [
        { type: 'text', messageId: 'm', text: 'hi', fromSubagent: false },
        { type: 'tool_call', toolUseId: 't', name: 'Echo', input: {}, fromSubagent: false },
      ],
    });
    const raw = db.select().from(rawEvents).all();
    expect(raw).toHaveLength(1);
    expect(JSON.parse(raw[0]?.rawJson ?? '')).toEqual({ kind: 'assistant' });
    const linked = db
      .select()
      .from(events)
      .where(eq(events.rawEventId, raw[0]?.id ?? -1))
      .all();
    expect(linked).toHaveLength(2);
  });

  it('keeps a raw message even when it normalizes to nothing', () => {
    const db = setup();
    expect(appendEvents(db, 's1', { raw: { engine: 'fake', json: { kind: 'unknown' } }, bodies: [] })).toEqual([]);
    expect(db.select().from(rawEvents).all()).toHaveLength(1);
  });

  it('lists only events after the given seq', () => {
    const db = setup();
    for (const text of ['a', 'b', 'c']) appendEvents(db, 's1', { bodies: [{ type: 'user_message', text }] });
    expect(listEvents(db, 's1', 1).map((e) => e.body)).toEqual([
      { type: 'user_message', text: 'b' },
      { type: 'user_message', text: 'c' },
    ]);
  });
});

describe('answerEvents', () => {
  it('reads only the latest messages, text and turn ends of one session, oldest first', () => {
    const db = setup();
    appendEvents(db, 's1', {
      bodies: [
        { type: 'user_message', text: 'q' },
        { type: 'thinking', messageId: 'm', text: 'hmm' },
        { type: 'text', messageId: 'm', text: 'one', fromSubagent: false },
        { type: 'text', messageId: 'm', text: 'two', fromSubagent: false },
        { type: 'final', result: 'success' },
        { type: 'status', status: 'idle' },
      ],
    });
    appendEvents(db, 's2', { bodies: [{ type: 'user_message', text: 'other' }] });
    expect(answerEvents(db, 's1').map((e) => [e.seq, e.body.type])).toEqual([
      [1, 'user_message'],
      [3, 'text'],
      [4, 'text'],
      [5, 'final'],
    ]);
    expect(answerEvents(db, 's1', 2).map((e) => e.seq)).toEqual([4, 5]);
    expect(answerEvents(db, 's1')[0]).toMatchObject({ sessionId: 's1', body: { type: 'user_message', text: 'q' } });
  });

  it('reads nothing for a session that does not exist, and starts its numbering at 1', () => {
    const db = setup();
    expect(listEvents(db, 'missing')).toEqual([]);
    expect(answerEvents(db, 'missing')).toEqual([]);
    expect(lastSeq(db, 'missing')).toBe(0);
  });
});
