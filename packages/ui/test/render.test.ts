import type { EngineEventBody, StoredEvent } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { toRows } from '../src/render/events.ts';

const stored = (bodies: EngineEventBody[]): StoredEvent[] =>
  bodies.map((body, i) => ({ sessionId: 's', seq: i + 1, createdAt: 'now', body }));

describe('toRows', () => {
  it('shows messages and tools, hides status, and flags failed turns', () => {
    const rows = toRows(
      stored([
        { type: 'user_message', text: 'hi' },
        { type: 'status', status: 'running' },
        { type: 'tool_call', toolUseId: 't', name: 'Echo', input: { text: 'hi' }, fromSubagent: false },
        { type: 'text', messageId: 'm', text: 'You said: hi', fromSubagent: false },
        { type: 'final', result: 'error' },
      ]),
    );
    expect(rows.map((r) => r.kind)).toEqual(['user', 'tool', 'assistant', 'notice']);
  });
});
