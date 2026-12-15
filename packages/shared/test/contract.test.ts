import { describe, expect, it } from 'vitest';
import {
  ClientMessage,
  CreateSessionRequest,
  EngineEventBody,
  MoveRequest,
  ServerMessage,
  SessionStatus,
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
