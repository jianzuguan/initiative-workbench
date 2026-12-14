import type { EngineEventBody, StoredEvent } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { compact, endNotice, summarize, type Turn, toTurns } from '../src/render/turns.ts';

const start = Date.parse('2026-01-01T00:00:00.000Z');
/** Events one second apart, numbered from 1. */
const stored = (bodies: EngineEventBody[]): StoredEvent[] =>
  bodies.map((body, i) => ({ sessionId: 's', seq: i + 1, createdAt: new Date(start + i * 1000).toISOString(), body }));

const prompt = (text: string): EngineEventBody => ({ type: 'user_message', text });
const say = (text: string, fromSubagent = false): EngineEventBody => ({
  type: 'text',
  messageId: `m-${text}`,
  text,
  fromSubagent,
});
const call = (toolUseId: string, name = 'Echo', input: unknown = { text: 'x' }): EngineEventBody => ({
  type: 'tool_call',
  toolUseId,
  name,
  input,
  fromSubagent: false,
});
const result = (toolUseId: string, output: unknown, isError = false): EngineEventBody => ({
  type: 'tool_result',
  toolUseId,
  output,
  isError,
});
const final = (r: 'success' | 'error' | 'interrupted', durationMs?: number): EngineEventBody =>
  durationMs === undefined ? { type: 'final', result: r } : { type: 'final', result: r, durationMs };

describe('toTurns', () => {
  it('splits a normal turn into prompt, working-out and final answer', () => {
    const [turn, ...rest] = toTurns(
      stored([
        prompt('hi'),
        { type: 'status', status: 'running' },
        say('Let me echo that back.'),
        call('t1'),
        result('t1', 'hi'),
        say('You said: hi'),
        final('success', 1500),
        { type: 'status', status: 'idle' },
      ]),
    );
    expect(rest).toEqual([]);
    expect(turn).toEqual({
      key: '1',
      prompt: 'hi',
      working: [
        { kind: 'text', key: '3', text: 'Let me echo that back.' },
        { kind: 'tool', key: 't1', name: 'Echo', input: { text: 'x' }, result: { output: 'hi', isError: false } },
      ],
      final: 'You said: hi',
      state: 'done',
      durationMs: 1500,
      toolCount: 1,
    });
  });

  it('pairs tool results with their calls by id, whatever the order', () => {
    const [turn] = toTurns(
      stored([
        prompt('go'),
        call('a', 'Read'),
        call('b', 'Bash'),
        result('b', 'ok'),
        result('a', 'boom', true),
        call('c', 'Grep'),
        result('unknown', 'ignored'),
        final('interrupted'),
      ]),
    );
    expect(turn?.working).toEqual([
      { kind: 'tool', key: 'a', name: 'Read', input: { text: 'x' }, result: { output: 'boom', isError: true } },
      { kind: 'tool', key: 'b', name: 'Bash', input: { text: 'x' }, result: { output: 'ok', isError: false } },
      { kind: 'tool', key: 'c', name: 'Grep', input: { text: 'x' } },
    ]);
    expect(turn?.toolCount).toBe(3);
  });

  it('gives an error turn no final answer and keeps its text in the working-out', () => {
    const [turn] = toTurns(
      stored([
        prompt('hi'),
        say('Trying'),
        { type: 'error', code: 'rate_limit', message: 'slow down', retryable: true },
        final('error'),
      ]),
    );
    expect(turn?.state).toBe('error');
    expect(turn?.final).toBeUndefined();
    expect(turn?.working.map((item) => item.kind === 'tool' || item.text)).toEqual(['Trying', 'Error: slow down']);
    expect(turn && endNotice(turn)).toBe('Turn ended with an error.');
  });

  it('gives an interrupted turn no final answer', () => {
    const [turn] = toTurns(stored([prompt('hi'), say('Halfway'), final('interrupted')]));
    expect(turn?.state).toBe('interrupted');
    expect(turn?.final).toBeUndefined();
    expect(turn?.working).toHaveLength(1);
    expect(turn && endNotice(turn)).toBe('Turn stopped before it finished.');
  });

  it('marks a turn as interrupted when a new prompt steers it', () => {
    const turns = toTurns(
      stored([prompt('first'), say('On it'), prompt('actually, second'), say('Done'), final('success')]),
    );
    expect(turns.map((t) => [t.prompt, t.state, t.final])).toEqual([
      ['first', 'interrupted', undefined],
      ['actually, second', 'done', 'Done'],
    ]);
    expect(turns[0]?.working).toEqual([{ kind: 'text', key: '2', text: 'On it' }]);
  });

  it('never takes subagent text as the final answer', () => {
    const [turn] = toTurns(stored([prompt('hi'), say('Main answer'), say('Subagent report', true), final('success')]));
    expect(turn?.final).toBe('Main answer');
    expect(turn?.working).toEqual([{ kind: 'text', key: '3', text: 'Subagent report' }]);
  });

  it('has no final answer when only subagents spoke', () => {
    const [turn] = toTurns(stored([prompt('hi'), say('Subagent report', true), final('success')]));
    expect(turn?.state).toBe('done');
    expect(turn?.final).toBeUndefined();
    expect(turn?.working).toHaveLength(1);
  });

  it('puts events before any prompt in a leading turn without one', () => {
    const turns = toTurns(
      stored([
        { type: 'status', status: 'idle' },
        say('Resumed'),
        { type: 'permission', requestId: 'r', toolName: 'Bash', input: {} },
        prompt('hi'),
      ]),
    );
    expect(turns).toHaveLength(2);
    expect(turns[0]?.prompt).toBeUndefined();
    expect(turns[0]?.working.map((item) => item.kind !== 'tool' && item.text)).toEqual([
      'Resumed',
      'Asked permission to use Bash',
    ]);
    expect(turns[1]?.prompt).toBe('hi');
  });

  it('drops leading status-only events', () => {
    expect(toTurns(stored([{ type: 'status', status: 'idle' }]))).toEqual([]);
    expect(toTurns([])).toEqual([]);
  });

  it('leaves the last turn running until its final arrives', () => {
    const [turn] = toTurns(
      stored([prompt('hi'), say('Thinking about it'), { type: 'thinking', messageId: 'k', text: 'hmm' }, call('t')]),
    );
    expect(turn?.state).toBe('running');
    expect(turn?.final).toBeUndefined();
    expect(turn?.durationMs).toBeUndefined();
    expect(turn?.working.map((item) => item.kind)).toEqual(['text', 'thinking', 'tool']);
    expect(turn && endNotice(turn)).toBeUndefined();
  });

  it('records questions as notices', () => {
    const [turn] = toTurns(
      stored([
        prompt('hi'),
        {
          type: 'question',
          requestId: 'q',
          questions: [
            { question: 'Which?', options: [] },
            { question: 'Why?', options: [] },
          ],
        },
      ]),
    );
    expect(turn?.working).toEqual([{ kind: 'notice', key: '2', text: 'Asked: Which? / Why?' }]);
  });

  it('times a turn from its prompt when the engine reports no duration', () => {
    const [turn] = toTurns(stored([prompt('hi'), say('a'), say('b'), final('success', 0)]));
    expect(turn?.durationMs).toBe(3000);
  });
});

describe('summarize', () => {
  const turn = (patch: Partial<Turn>): Turn => ({ key: '1', working: [], state: 'done', toolCount: 0, ...patch });

  it('counts time, tools, messages and notices', () => {
    expect(
      summarize(
        turn({
          durationMs: 3210,
          toolCount: 2,
          working: [
            { kind: 'text', key: 'a', text: 'x' },
            { kind: 'notice', key: 'b', text: 'y' },
          ],
        }),
      ),
    ).toBe('Worked for 3.2s · 2 tool calls · 1 message · 1 notice');
  });

  it('says it is working while running, and leaves out zero counts', () => {
    expect(summarize(turn({ state: 'running', toolCount: 1 }))).toBe('Working… · 1 tool call');
    expect(summarize(turn({}))).toBe('Worked');
  });
});

describe('compact', () => {
  it('shows strings as they are and other values as JSON, cut to length', () => {
    expect(compact('hi')).toBe('hi');
    expect(compact({ a: 1 })).toBe('{"a":1}');
    expect(compact(undefined)).toBe('');
    expect(compact('abcdef', 4)).toBe('abc…');
  });
});
