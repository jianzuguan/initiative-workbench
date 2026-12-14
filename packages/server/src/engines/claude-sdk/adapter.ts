import { randomUUID } from 'node:crypto';
import {
  type CanUseTool,
  type Options,
  type PermissionResult,
  type PermissionUpdate,
  query as sdkQuery,
} from '@anthropic-ai/claude-agent-sdk';
import type { EngineEventBody } from '@iw/shared';
import type { AnswerPayload, EngineAdapter, EngineBatch, EngineSession, SessionSpec } from '../types.ts';
import { createInputQueue } from './input-queue.ts';
import { normalize } from './normalize.ts';

export type QueryFn = typeof sdkQuery;

type Pending = {
  kind: 'permission' | 'question';
  input: Record<string, unknown>;
  suggestions: PermissionUpdate[] | undefined;
  resolve: (result: PermissionResult) => void;
};

type AskInput = { questions?: { question: string; options?: { label: string }[] }[] };

/**
 * Engine over the Claude Agent SDK: one long-lived `query()` per session, fed by a streaming
 * input queue. Tool permissions and AskUserQuestion never auto-resolve: they become events and
 * wait for `answer()` (docs/DECISIONS.md).
 */
export function createClaudeSdkEngine(opts: {
  env: NodeJS.ProcessEnv;
  authMode: 'oauth' | 'api-key';
  query?: QueryFn;
}): EngineAdapter {
  const query = opts.query ?? sdkQuery;

  return {
    id: 'claude-sdk',
    async start(spec: SessionSpec, onBatch: (batch: EngineBatch) => void): Promise<EngineSession> {
      const env = { ...opts.env };
      // In oauth mode a stray API key would silently win over the subscription token.
      if (opts.authMode === 'oauth') delete env.ANTHROPIC_API_KEY;

      const pending = new Map<string, Pending>();
      const queue = createInputQueue();
      const emit = (raw: unknown, bodies: EngineEventBody[]) => onBatch({ raw, bodies });
      let interrupting = false;

      const canUseTool: CanUseTool = (toolName, input, { signal, suggestions, decisionReason }) => {
        const requestId = randomUUID();
        const isQuestion = toolName === 'AskUserQuestion';
        const result = new Promise<PermissionResult>((resolve) => {
          pending.set(requestId, { kind: isQuestion ? 'question' : 'permission', input, suggestions, resolve });
        });
        signal.addEventListener('abort', () => {
          pending.get(requestId)?.resolve({ behavior: 'deny', message: 'Request cancelled' });
          pending.delete(requestId);
        });
        const body: EngineEventBody = isQuestion
          ? {
              type: 'question',
              requestId,
              questions: ((input as AskInput).questions ?? []).map((q) => ({
                question: q.question,
                options: (q.options ?? []).map((option) => option.label),
              })),
            }
          : { type: 'permission', requestId, toolName, input, reason: decisionReason };
        emit({ canUseTool: { requestId, toolName, input } }, [body, { type: 'status', status: 'requires_action' }]);
        return result;
      };

      const options: Options = {
        cwd: spec.cwd,
        additionalDirectories: spec.additionalDirectories,
        settingSources: ['user', 'project', 'local'],
        permissionMode: spec.permissionMode,
        includePartialMessages: false,
        systemPrompt: { type: 'preset', preset: 'claude_code' },
        canUseTool,
        env,
        ...(spec.model ? { model: spec.model } : {}),
      };
      let engineSessionId = spec.sessionId;
      if (!spec.resume) {
        options.sessionId = spec.sessionId;
      } else if (spec.resume.fork) {
        options.resume = spec.resume.engineSessionId;
        options.forkSession = true;
        options.sessionId = spec.sessionId;
        if (spec.resume.fork.upToMessageId) options.resumeSessionAt = spec.resume.fork.upToMessageId;
      } else {
        options.resume = spec.resume.engineSessionId;
        engineSessionId = spec.resume.engineSessionId;
      }

      const q = query({ prompt: queue.messages, options });

      const reader = (async () => {
        try {
          for await (const message of q) {
            let bodies = normalize(message);
            if (interrupting && message.type === 'result') {
              interrupting = false;
              bodies = bodies
                .filter((body) => body.type !== 'error')
                .map((body) => (body.type === 'final' ? { ...body, result: 'interrupted' as const } : body));
            }
            emit(message, bodies);
          }
        } catch (error) {
          const text = error instanceof Error ? error.message : String(error);
          emit({ error: text }, [{ type: 'error', code: 'engine_failed', message: text, retryable: false }]);
        } finally {
          emit({ ended: true }, [{ type: 'status', status: 'stopped' }]);
        }
      })();

      const denyAll = (message: string) => {
        for (const entry of pending.values()) entry.resolve({ behavior: 'deny', message });
        pending.clear();
      };

      return {
        engineSessionId,
        async send(text) {
          queue.push({ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null });
          emit({ send: text }, [{ type: 'status', status: 'running' }]);
        },
        async interrupt() {
          interrupting = true;
          denyAll('Interrupted by user');
          await q.interrupt();
        },
        async answer(requestId, response: AnswerPayload) {
          const entry = pending.get(requestId);
          if (!entry) throw new Error(`No pending request ${requestId}`);
          if (entry.kind !== response.kind) throw new Error(`Request ${requestId} expects a ${entry.kind} answer`);
          pending.delete(requestId);
          if (response.kind === 'question') {
            entry.resolve({ behavior: 'allow', updatedInput: { ...entry.input, answers: response.answers } });
          } else if (response.decision === 'allow') {
            entry.resolve({
              behavior: 'allow',
              updatedInput: entry.input,
              ...(response.remember && entry.suggestions ? { updatedPermissions: entry.suggestions } : {}),
            });
          } else {
            entry.resolve({ behavior: 'deny', message: response.message ?? 'Denied by user' });
          }
          emit({ answer: { requestId, response } }, [{ type: 'status', status: 'running' }]);
        },
        async setPermissionMode(mode) {
          await q.setPermissionMode(mode);
        },
        async stop() {
          denyAll('Session stopped');
          queue.end();
          q.close();
          await reader;
        },
      };
    },
  };
}
