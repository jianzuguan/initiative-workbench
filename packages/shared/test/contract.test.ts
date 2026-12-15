import { describe, expect, it } from 'vitest';
import {
  ClientMessage,
  CreateSessionRequest,
  EngineEventBody,
  Health,
  SendMessageRequest,
  ServerMessage,
  Session,
  SessionStatus,
  StoredEvent,
} from '../src/index.ts';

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

  it('accepts exactly the agreed status, result and message names', () => {
    for (const status of ['idle', 'working', 'needs_input', 'ready_for_review', 'done', 'failed', 'stopped']) {
      expect(SessionStatus.parse(status)).toBe(status);
    }
    expect(SessionStatus.safeParse('').success).toBe(false);
    for (const status of ['starting', 'idle', 'running', 'requires_action', 'stopped'] as const) {
      expect(EngineEventBody.parse({ type: 'status', status })).toEqual({ type: 'status', status });
    }
    for (const result of ['success', 'error', 'interrupted'] as const) {
      expect(EngineEventBody.parse({ type: 'final', result })).toEqual({ type: 'final', result });
    }
    expect(ClientMessage.parse({ type: 'subscribe', sessionId: 's', afterSeq: 0 }).type).toBe('subscribe');
    expect(ClientMessage.parse({ type: 'unsubscribe', sessionId: 's' }).type).toBe('unsubscribe');
    const event = { sessionId: 's', seq: 1, createdAt: 'now', body: { type: 'user_message', text: 'hi' } };
    expect(ServerMessage.parse({ type: 'event', event })).toEqual({ type: 'event', event });
    const session = {
      id: 's',
      title: 't',
      engine: 'fake',
      engineSessionId: null,
      cwd: '/tmp',
      status: 'idle',
      createdAt: 'now',
      closedAt: null,
    };
    expect(ServerMessage.parse({ type: 'session', session })).toEqual({ type: 'session', session });
    expect(StoredEvent.safeParse({ ...event, seq: undefined }).success).toBe(false);
  });

  it('validates API requests and the session shape', () => {
    expect(CreateSessionRequest.safeParse({ title: 'x'.repeat(200) }).success).toBe(true);
    expect(CreateSessionRequest.safeParse({ title: 'x'.repeat(201) }).success).toBe(false);
    expect(CreateSessionRequest.safeParse({ title: '' }).success).toBe(false);
    expect(SendMessageRequest.safeParse({ text: 'hello there' }).success).toBe(true);
    expect(SendMessageRequest.safeParse({ text: '' }).success).toBe(false);
    expect(Health.safeParse({ ok: false, version: '1', engine: 'fake', authMode: 'oauth' }).success).toBe(false);
    expect(Session.safeParse({ id: 's' }).success).toBe(false);
  });
});
