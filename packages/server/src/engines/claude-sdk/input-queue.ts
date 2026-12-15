import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';

/**
 * The prompt stream for one long-lived SDK query. Messages pushed while a turn runs are
 * delivered to Claude as they arrive (streaming input), which also enables interrupt().
 */
export function createInputQueue() {
  const pending: SDKUserMessage[] = [];
  let wake: (() => void) | undefined;
  let ended = false;

  async function* messages(): AsyncGenerator<SDKUserMessage> {
    while (true) {
      while (pending.length) yield pending.shift() as SDKUserMessage;
      if (ended) return;
      await new Promise<void>((resolve) => {
        wake = resolve;
      });
      wake = undefined;
    }
  }

  return {
    messages: messages(),
    push(message: SDKUserMessage) {
      if (ended) throw new Error('Input queue is closed');
      pending.push(message);
      wake?.();
    },
    end() {
      ended = true;
      wake?.();
    },
  };
}
