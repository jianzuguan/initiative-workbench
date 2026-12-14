import { describe, expect, it } from 'vitest';
import { ClientMessage, EngineEventBody, ServerMessage } from '../src/index.ts';

describe('shared contract', () => {
  it('round-trips every engine event type through JSON', () => {
    const bodies: EngineEventBody[] = [
      { type: 'status', status: 'running' },
      { type: 'user_message', text: 'hi' },
      { type: 'text', messageId: 'm', text: 'hello', fromSubagent: false },
      { type: 'thinking', messageId: 'm', text: 'hmm' },
      { type: 'tool_call', toolUseId: 't', name: 'Bash', input: { command: 'ls' }, fromSubagent: true },
      { type: 'tool_result', toolUseId: 't', output: 'ok', isError: false },
      { type: 'question', requestId: 'q', questions: [{ question: 'Which?', options: ['a', 'b'] }] },
      { type: 'permission', requestId: 'p', toolName: 'Bash', input: {}, reason: 'rule' },
      { type: 'final', result: 'success', costUsd: 0.01, durationMs: 5 },
      { type: 'error', code: 'rate_limit', message: 'slow down', retryable: true },
      { type: 'meta', kind: 'init', data: { model: 'x' } },
    ];
    for (const body of bodies) expect(EngineEventBody.parse(JSON.parse(JSON.stringify(body)))).toEqual(body);
  });

  it('rejects unknown event types and malformed client messages', () => {
    expect(EngineEventBody.safeParse({ type: 'nope' }).success).toBe(false);
    expect(ClientMessage.safeParse({ type: 'subscribe', sessionId: 's', afterSeq: -1 }).success).toBe(false);
    expect(ServerMessage.safeParse({ type: 'error', message: 'x' }).success).toBe(true);
  });
});
