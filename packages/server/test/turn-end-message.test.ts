import type { EngineEventBody, StoredEvent } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { turnEndMessage } from '../src/store/branch.ts';

const history = (...bodies: EngineEventBody[]): StoredEvent[] =>
  bodies.map((body, i) => ({ sessionId: 's', seq: i + 1, createdAt: 't', body }));

describe('turnEndMessage', () => {
  it('names the last top-level text of the turn, without its block index', () => {
    const events = history(
      { type: 'user_message', text: 'hi' },
      { type: 'text', messageId: 'a1:0', text: 'looking', fromSubagent: false },
      { type: 'tool_call', toolUseId: 't', name: 'Read', input: {}, fromSubagent: false },
      { type: 'text', messageId: 'sub:0', text: 'subagent', fromSubagent: true },
      { type: 'text', messageId: 'a2:1', text: 'answer', fromSubagent: false },
      { type: 'tool_result', toolUseId: 't', output: '', isError: false },
      { type: 'final', result: 'success' },
    );
    expect(turnEndMessage(events, 7)).toEqual({ upToMessageId: 'a2' });
  });

  it('keeps an id without a block index as it is', () => {
    const events = history(
      { type: 'text', messageId: 'm1b', text: 'answer', fromSubagent: false },
      { type: 'final', result: 'success' },
    );
    expect(turnEndMessage(events, 2)).toEqual({ upToMessageId: 'm1b' });
  });

  it('looks no further back than the turn’s own prompt or the previous turn', () => {
    const fromEarlier = history(
      { type: 'text', messageId: 'old:0', text: 'earlier', fromSubagent: false },
      { type: 'final', result: 'success' },
      { type: 'final', result: 'success' },
    );
    expect(turnEndMessage(fromEarlier, 3)).toEqual({ error: 'That turn has no answer to fork from' });
    const afterPrompt = history(
      { type: 'text', messageId: 'old:0', text: 'earlier', fromSubagent: false },
      { type: 'user_message', text: 'next' },
      { type: 'final', result: 'success' },
    );
    expect(turnEndMessage(afterPrompt, 3)).toEqual({ error: 'That turn has no answer to fork from' });
    const onlySubagent = history(
      { type: 'text', messageId: 'sub:0', text: 'subagent', fromSubagent: true },
      { type: 'final', result: 'success' },
    );
    expect(turnEndMessage(onlySubagent, 2)).toEqual({ error: 'That turn has no answer to fork from' });
  });

  it('refuses a seq that is not the end of a finished turn', () => {
    const events = history(
      { type: 'text', messageId: 'a:0', text: 'cut', fromSubagent: false },
      { type: 'final', result: 'error' },
    );
    const refused = { error: 'Fork from the end of a finished turn' };
    expect(turnEndMessage(events, 1)).toEqual(refused);
    expect(turnEndMessage(events, 2)).toEqual(refused);
    expect(turnEndMessage(events, 3)).toEqual(refused);
  });
});
