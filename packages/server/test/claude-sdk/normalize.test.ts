import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { describe, expect, it } from 'vitest';
import { normalize } from '../../src/engines/claude-sdk/normalize.ts';

/** Each fixture line is one SDK message, shaped like the SDK's own types. */
function fixture(name: string) {
  return readFileSync(join(import.meta.dirname, '../fixtures/claude-sdk', `${name}.jsonl`), 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => normalize(JSON.parse(line) as SDKMessage));
}

describe('normalize', () => {
  it('maps a plain turn: init, state changes, thinking, text and a successful result', () => {
    const [init, running, userEcho, assistant, result, idle] = fixture('simple-turn');
    expect(init).toEqual([
      {
        type: 'meta',
        kind: 'init',
        data: {
          model: 'claude-opus-5-5',
          cwd: '/work',
          permissionMode: 'default',
          apiKeySource: 'none',
          claudeCodeVersion: '2.1.0',
        },
      },
    ]);
    expect(running).toEqual([{ type: 'status', status: 'running' }]);
    expect(userEcho).toEqual([]);
    expect(assistant).toEqual([
      { type: 'thinking', messageId: 'u-a1:0', text: 'Greet back.' },
      { type: 'text', messageId: 'u-a1:1', text: 'Hi there!', fromSubagent: false },
    ]);
    expect(result).toEqual([
      { type: 'final', result: 'success', costUsd: 0.0123, durationMs: 1200 },
      { type: 'status', status: 'idle' },
    ]);
    expect(idle).toEqual([{ type: 'status', status: 'idle' }]);
  });

  it('maps tool calls and results, marks subagent work and drops blank text', () => {
    const [call, result, subCall, subResult, blank] = fixture('tool-turn');
    expect(call).toEqual([
      { type: 'text', messageId: 'u-a2:0', text: 'Let me look.', fromSubagent: false },
      { type: 'tool_call', toolUseId: 'toolu_1', name: 'Bash', input: { command: 'ls' }, fromSubagent: false },
    ]);
    expect(result).toEqual([{ type: 'tool_result', toolUseId: 'toolu_1', output: 'README.md\n', isError: false }]);
    expect(subCall).toEqual([
      { type: 'tool_call', toolUseId: 'toolu_2', name: 'Read', input: { file_path: '/nope' }, fromSubagent: true },
    ]);
    expect(subResult).toEqual([
      {
        type: 'tool_result',
        toolUseId: 'toolu_2',
        output: [{ type: 'text', text: 'File does not exist.' }],
        isError: true,
      },
    ]);
    expect(blank).toEqual([]);
  });

  it('maps API errors, error results and system notices; ignores the rest', () => {
    const [apiError, result, denied, compact, task, partial] = fixture('error-turn');
    // Only the error: the placeholder text ("API Error: …") would show the error twice.
    expect(apiError).toEqual([
      { type: 'error', code: 'rate_limit', message: 'Claude API error: rate_limit', retryable: true },
    ]);
    expect(result).toEqual([
      { type: 'final', result: 'error', costUsd: 0.5, durationMs: 5000 },
      { type: 'error', code: 'error_max_turns', message: 'Reached maximum number of turns (10)', retryable: false },
      { type: 'status', status: 'idle' },
    ]);
    expect(denied).toEqual([{ type: 'meta', kind: 'notification', data: { permissionDenied: 'Bash' } }]);
    expect(compact).toEqual([{ type: 'meta', kind: 'compact', data: {} }]);
    expect(task).toEqual([{ type: 'meta', kind: 'task', data: { subtype: 'task_started' } }]);
    expect(partial).toEqual([]);
  });
});
