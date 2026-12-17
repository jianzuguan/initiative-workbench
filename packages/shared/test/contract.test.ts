import { describe, expect, it } from 'vitest';
import {
  ClaudeAccount,
  ClaudeLogin,
  ClaudeLoginCodeRequest,
  ClientMessage,
  CreateSessionRequest,
  EngineEventBody,
  Health,
  MoveRequest,
  SendMessageRequest,
  ServerMessage,
  Session,
  SessionStatus,
  StoredEvent,
  Tree,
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
      initiativeId: null,
      groupId: null,
      featureId: null,
      workItemId: null,
      directionId: null,
      kind: 'main',
      parentSessionId: null,
      archivedAt: null,
      order: 0,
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

  it('accepts the tree message and a nested tree', () => {
    expect(ServerMessage.parse({ type: 'tree' })).toEqual({ type: 'tree' });
    const counts = Object.fromEntries(SessionStatus.options.map((s) => [s, 0]));
    const group = { id: 'g', initiativeId: 'i', parentGroupId: null, name: 'g', order: 0, archivedAt: null };
    const tree = {
      initiatives: [
        {
          initiative: {
            id: 'i',
            slug: 'i',
            name: 'i',
            description: '',
            order: 0,
            cwd: '/',
            createdAt: 't',
            archivedAt: null,
          },
          counts,
          directions: [
            {
              direction: {
                id: 'd',
                initiativeId: 'i',
                name: 'd',
                description: '',
                state: 'exploring',
                order: 0,
                createdAt: 't',
                archivedAt: null,
              },
              counts,
              features: [],
              sessions: [],
            },
          ],
          groups: [
            {
              group,
              counts,
              groups: [{ group: { ...group, id: 'g2', parentGroupId: 'g' }, counts, groups: [], sessions: [] }],
              sessions: [],
            },
          ],
          features: [],
          sessions: [],
        },
      ],
      unsorted: { counts, sessions: [] },
    };
    expect(Tree.parse(JSON.parse(JSON.stringify(tree)))).toEqual(tree);
    expect(Tree.safeParse({ ...tree, unsorted: { counts: {}, sessions: [] } }).success).toBe(false);
  });

  it('validates move requests and create-session placement', () => {
    expect(MoveRequest.safeParse({ kind: 'session', id: 's', parentId: null, index: 0 }).success).toBe(true);
    expect(MoveRequest.safeParse({ kind: 'repo', id: 's', index: 0 }).success).toBe(false);
    expect(CreateSessionRequest.parse({ title: 't', featureId: 'f' })).toEqual({ title: 't', featureId: 'f' });
  });
});

describe('Claude account contract', () => {
  it('accepts each sign-in state and refuses anything else', () => {
    for (const login of [
      { state: 'idle' },
      { state: 'waiting', url: null },
      { state: 'waiting', url: 'https://claude.ai/oauth/authorize?z-x' },
      { state: 'failed', error: 'nope' },
    ]) {
      expect(ClaudeLogin.parse(login)).toEqual(login);
    }
    for (const login of [{ state: 'waiting', url: 'not a link' }, { state: 'failed' }, { state: 'done' }, {}]) {
      expect(ClaudeLogin.safeParse(login).success).toBe(false);
    }
    const account = {
      signedIn: false,
      method: 'none',
      email: null,
      canSignIn: true,
      note: null,
      login: { state: 'idle' },
    };
    expect(ClaudeAccount.parse(account)).toEqual(account);
    expect(ClaudeAccount.safeParse({ ...account, signedIn: 'no' }).success).toBe(false);
    expect(ClaudeAccount.safeParse({ ...account, login: undefined }).success).toBe(false);
  });

  it('takes a pasted code trimmed, and not an empty or huge one', () => {
    expect(ClaudeLoginCodeRequest.parse({ code: '  abc#def \n' })).toEqual({ code: 'abc#def' });
    expect(ClaudeLoginCodeRequest.parse({ code: 'x'.repeat(2000) }).code).toHaveLength(2000);
    for (const code of ['', '   ', 'x'.repeat(2001), 5]) {
      expect(ClaudeLoginCodeRequest.safeParse({ code }).success).toBe(false);
    }
  });
});
