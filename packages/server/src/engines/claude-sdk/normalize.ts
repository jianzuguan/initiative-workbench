import type { SDKMessage, SessionMessage } from '@anthropic-ai/claude-agent-sdk';
import type { EngineEventBody } from '@iw/shared';
import type { TranscriptEntry } from '../types.ts';

/** Assistant API errors worth retrying later (the SDK has already retried what it could). */
const RETRYABLE = new Set(['rate_limit', 'overloaded', 'server_error']);

type Block = { type: string; [key: string]: unknown };

/**
 * One SDK message → the normalized events it means (docs/PLAN.md §3). Pure.
 * Messages with no meaning for the app return [] and are kept only as raw events.
 */
export function normalize(message: SDKMessage): EngineEventBody[] {
  switch (message.type) {
    case 'assistant': {
      const fromSubagent = message.parent_tool_use_id !== null;
      const bodies: EngineEventBody[] = [];
      if (message.error) {
        bodies.push({
          type: 'error',
          code: message.error,
          message: `Claude API error: ${message.error}`,
          retryable: RETRYABLE.has(message.error),
        });
      }
      // On an API error the content is only a placeholder ("API Error: …"); the error body says it.
      const content = message.error ? [] : (message.message.content as unknown as Block[]);
      bodies.push(...assistantBlocks(message.uuid, content, fromSubagent));
      return bodies;
    }

    case 'user':
      // Echoes of our own prompts are not re-emitted (the supervisor stores what we sent);
      // only tool results matter here.
      return toolResults(message.message.content);

    case 'result':
      if (message.subtype === 'success') {
        return [
          { type: 'final', result: 'success', costUsd: message.total_cost_usd, durationMs: message.duration_ms },
          { type: 'status', status: 'idle' },
        ];
      }
      return [
        { type: 'final', result: 'error', costUsd: message.total_cost_usd, durationMs: message.duration_ms },
        {
          type: 'error',
          code: message.subtype,
          message: message.errors.join('\n') || message.subtype,
          retryable: false,
        },
        { type: 'status', status: 'idle' },
      ];

    case 'system':
      switch (message.subtype) {
        // With streaming input, init arrives after the first prompt, mid-turn: it carries no status.
        case 'init':
          return [
            {
              type: 'meta',
              kind: 'init',
              data: {
                model: message.model,
                cwd: message.cwd,
                permissionMode: message.permissionMode,
                apiKeySource: message.apiKeySource,
                claudeCodeVersion: message.claude_code_version,
              },
            },
          ];
        case 'session_state_changed':
          return [{ type: 'status', status: message.state }];
        case 'compact_boundary':
          return [{ type: 'meta', kind: 'compact', data: {} }];
        case 'api_retry':
          return [{ type: 'meta', kind: 'retry', data: {} }];
        case 'task_started':
        case 'task_progress':
        case 'task_updated':
        case 'task_notification':
          return [{ type: 'meta', kind: 'task', data: { subtype: message.subtype } }];
        case 'permission_denied':
          return [{ type: 'meta', kind: 'notification', data: { permissionDenied: message.tool_name } }];
        default:
          return [];
      }

    default:
      return [];
  }
}

function assistantBlocks(uuid: string, content: Block[], fromSubagent: boolean): EngineEventBody[] {
  const bodies: EngineEventBody[] = [];
  content.forEach((block, index) => {
    const messageId = `${uuid}:${index}`;
    if (block.type === 'text' && typeof block.text === 'string' && block.text.trim()) {
      bodies.push({ type: 'text', messageId, text: block.text, fromSubagent });
    } else if (block.type === 'thinking' && typeof block.thinking === 'string' && block.thinking.trim()) {
      bodies.push({ type: 'thinking', messageId, text: block.thinking });
    } else if (block.type === 'tool_use') {
      bodies.push({
        type: 'tool_call',
        toolUseId: String(block.id),
        name: String(block.name),
        input: block.input,
        fromSubagent,
      });
    }
  });
  return bodies;
}

function toolResults(content: unknown): EngineEventBody[] {
  if (!Array.isArray(content)) return [];
  return (content as Block[])
    .filter((block) => block.type === 'tool_result')
    .map((block) => ({
      type: 'tool_result' as const,
      toolUseId: String(block.tool_use_id),
      output: block.content,
      isError: block.is_error === true,
    }));
}

/**
 * A prompt as Claude Code saved it → what was asked. Slash commands are saved wrapped in tags
 * (`<command-name>/model</command-name>…`): they become the command typed. Their output and
 * caveats (`<local-command-…>`) are not prompts, so they become nothing.
 */
export function promptText(content: unknown): string | undefined {
  const text =
    typeof content === 'string'
      ? content
      : Array.isArray(content)
        ? (content as Block[])
            .filter((block) => block.type === 'text' && typeof block.text === 'string')
            .map((block) => block.text as string)
            .join('\n')
        : '';
  if (!text.trim() || text.startsWith('<local-command-')) return undefined;
  const command = text.match(/<command-name>([^<]*)<\/command-name>/);
  if (!command) return text;
  const args = text.match(/<command-args>([^<]*)<\/command-args>/)?.[1]?.trim();
  return args ? `${command[1]} ${args}` : command[1];
}

/** A saved conversation (`getSessionMessages`) → normalized entries, oldest first. Pure. */
export function fromTranscript(messages: SessionMessage[]): TranscriptEntry[] {
  return messages.flatMap((message): TranscriptEntry[] => {
    const content = (message.message as { content?: unknown } | null)?.content;
    if (message.type === 'assistant') {
      const fromSubagent = message.parent_tool_use_id !== null;
      const blocks = Array.isArray(content) ? (content as Block[]) : [];
      return [{ id: message.uuid, bodies: assistantBlocks(message.uuid, blocks, fromSubagent) }];
    }
    if (message.type !== 'user') return [];
    const results = toolResults(content);
    if (results.length) return [{ id: message.uuid, bodies: results }];
    const prompt = promptText(content);
    return [{ id: message.uuid, bodies: prompt === undefined ? [] : [{ type: 'user_message', text: prompt }] }];
  });
}
