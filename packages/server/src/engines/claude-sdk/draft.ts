import type { SDKPartialAssistantMessage } from '@anthropic-ai/claude-agent-sdk';

/**
 * The text Claude is typing after one streaming event, or undefined when the event doesn't change it.
 * Only top-level text counts: subagent and thinking blocks are not shown live. Pure.
 */
export function nextDraft(draft: string, message: SDKPartialAssistantMessage): string | undefined {
  if (message.parent_tool_use_id !== null) return undefined;
  const { event } = message;
  if (event.type === 'content_block_start') return event.content_block.type === 'text' ? '' : undefined;
  if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') return draft + event.delta.text;
  return undefined;
}
