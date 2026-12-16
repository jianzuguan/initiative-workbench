import type { SDKPartialAssistantMessage } from '@anthropic-ai/claude-agent-sdk';
import { describe, expect, it } from 'vitest';
import { nextDraft } from '../../src/engines/claude-sdk/draft.ts';

const streamEvent = (event: unknown, parent: string | null = null) =>
  ({
    type: 'stream_event',
    event,
    parent_tool_use_id: parent,
    uuid: 'u',
    session_id: 's',
  }) as unknown as SDKPartialAssistantMessage;
const textDelta = (text: string, parent: string | null = null) =>
  streamEvent({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }, parent);

describe('nextDraft', () => {
  it('starts a new draft at each text block and appends text deltas', () => {
    expect(
      nextDraft(
        'old',
        streamEvent({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }),
      ),
    ).toBe('');
    expect(nextDraft('Hel', textDelta('lo'))).toBe('Hello');
  });

  it('ignores thinking, tool input and other stream events', () => {
    expect(
      nextDraft(
        'x',
        streamEvent({
          type: 'content_block_start',
          index: 1,
          content_block: { type: 'tool_use', id: 't', name: 'Read', input: {} },
        }),
      ),
    ).toBeUndefined();
    expect(
      nextDraft(
        'x',
        streamEvent({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'hm' } }),
      ),
    ).toBeUndefined();
    expect(
      nextDraft(
        'x',
        streamEvent({ type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{' } }),
      ),
    ).toBeUndefined();
    expect(nextDraft('x', streamEvent({ type: 'message_stop' }))).toBeUndefined();
  });

  it('ignores what subagents type', () => {
    expect(nextDraft('', textDelta('sub', 'tool-1'))).toBeUndefined();
  });
});
