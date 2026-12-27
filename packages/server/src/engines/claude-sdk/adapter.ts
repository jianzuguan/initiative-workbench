import { randomUUID } from 'node:crypto';
import {
  type CanUseTool,
  type Options,
  type PermissionResult,
  type PermissionUpdate,
  forkSession as sdkForkSession,
  getSessionMessages as sdkGetSessionMessages,
  query as sdkQuery,
} from '@anthropic-ai/claude-agent-sdk';
import type { EngineEventBody } from '@iw/shared';
import type {
  AnswerPayload,
  CompleteRequest,
  EngineAdapter,
  EngineBatch,
  EngineSession,
  SessionSpec,
} from '../types.ts';
import { createClaudeAccount } from './account.ts';
import { claudeBinary, type RunClaude, spawnClaude } from './cli.ts';
import { nextDraft } from './draft.ts';
import { createInputQueue } from './input-queue.ts';
import { fromTranscript, normalize } from './normalize.ts';

export type QueryFn = typeof sdkQuery;
export type ForkFn = typeof sdkForkSession;
export type MessagesFn = typeof sdkGetSessionMessages;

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
  forkSession?: ForkFn;
  /** How long a one-off `complete` may take before it is stopped. Default one minute. */
  completeTimeoutMs?: number;
  /** Runs Claude Code's own commands (`auth status`, `auth login`); defaults to the SDK's binary. */
  runClaude?: RunClaude;
  getSessionMessages?: MessagesFn;
  /** The Claude Code binary terminals run when the user has none installed; defaults to the SDK's own. */
  binary?: () => string;
}): EngineAdapter {
  const query = opts.query ?? sdkQuery;
  const forkSession = opts.forkSession ?? sdkForkSession;
  const getSessionMessages = opts.getSessionMessages ?? sdkGetSessionMessages;
  // Work that sets CLAUDE_CONFIG_DIR on this process (see fork) runs one at a time.
  let configDirWork: Promise<unknown> = Promise.resolve();
  const withSessionsConfigDir = <T>(work: () => Promise<T>): Promise<T> => {
    const run = configDirWork.then(() => withConfigDir(opts.env.CLAUDE_CONFIG_DIR, work));
    configDirWork = run.catch(() => undefined);
    return run;
  };
  const history = async ({ id, cwd }: { id: string; cwd: string }) =>
    fromTranscript(await withSessionsConfigDir(() => getSessionMessages(id, { dir: cwd })));
  const sessionEnv = () => {
    const env = { ...opts.env };
    // In oauth mode a stray API key would silently win over the subscription token.
    if (opts.authMode === 'oauth') delete env.ANTHROPIC_API_KEY;
    return env;
  };

  return {
    id: 'claude-sdk',
    account: createClaudeAccount({ run: opts.runClaude ?? spawnClaude(sessionEnv()), authMode: opts.authMode }),
    // The SDK copies the transcript file in this process, with no subprocess. It finds transcripts
    // through CLAUDE_CONFIG_DIR, which sessions get from `opts.env` (the app's env file), so that
    // value is applied to this process for the duration of the copy. Forks run one at a time.
    fork(engineSessionId, options) {
      return withSessionsConfigDir(async () => (await forkSession(engineSessionId, options)).sessionId);
    },
    // Read the same way as a fork: in this process, from the transcript Claude Code saved.
    history,
    // In a terminal, `claude` is the user's own install, or else the binary the sessions run. Either reads the
    // same login and writes the same transcripts.
    cli: {
      installed: 'claude',
      file: (opts.binary ?? claudeBinary)(),
      args: [],
      // As for the sessions: in oauth mode a stray API key would silently win over the subscription.
      unsetEnv: opts.authMode === 'oauth' ? ['ANTHROPIC_API_KEY'] : [],
    },
    async cliArgs(conversation) {
      const exists = (await history(conversation)).length > 0;
      return [exists ? '--resume' : '--session-id', conversation.id];
    },
    // Option names checked against the SDK reference (code.claude.com/docs/en/agent-sdk/typescript)
    // and its types: `tools: []` turns off every built-in tool, `settingSources: []` reads no
    // settings or CLAUDE.md, `persistSession: false` saves no transcript.
    // A stalled call is stopped after `completeTimeoutMs` (abortController ends the subprocess).
    async complete(request: CompleteRequest) {
      const abortController = new AbortController();
      const timer = setTimeout(() => abortController.abort(), opts.completeTimeoutMs ?? 60_000);
      try {
        const q = query({
          prompt: request.prompt,
          options: {
            systemPrompt: request.system,
            tools: [],
            maxTurns: 1,
            settingSources: [],
            persistSession: false,
            thinking: { type: 'disabled' },
            env: sessionEnv(),
            abortController,
            ...(request.model ? { model: request.model } : {}),
          },
        });
        for await (const message of q) {
          if (abortController.signal.aborted) break;
          if (message.type !== 'result') continue;
          if (message.subtype === 'success' && !message.is_error) return message.result.trim();
          throw new Error(`Claude could not answer (${message.subtype})`);
        }
      } catch (error) {
        if (!abortController.signal.aborted) throw error;
      } finally {
        clearTimeout(timer);
      }
      throw new Error(
        abortController.signal.aborted ? 'Claude took too long to answer' : 'Claude ended without an answer',
      );
    },
    async start(
      spec: SessionSpec,
      onBatch: (batch: EngineBatch) => void,
      onDraft?: (text: string) => void,
    ): Promise<EngineSession> {
      const env = sessionEnv();

      const pending = new Map<string, Pending>();
      const queue = createInputQueue();
      const emit = (raw: unknown, bodies: EngineEventBody[]) => onBatch({ raw, bodies });
      // A turn is in flight from send() until its result; an interrupt only rewrites that turn's result.
      let turnActive = false;
      let interrupting = false;
      let ended = false;
      // After a request is answered or cancelled: still waiting on others, or back to work?
      const afterRequest = (): EngineEventBody =>
        ({ type: 'status', status: pending.size ? 'requires_action' : 'running' }) as const;
      const cancelled = (requestId: string, reason: string): EngineEventBody => ({
        type: 'meta',
        kind: 'request_cancelled',
        data: { requestId, reason },
      });

      const canUseTool: CanUseTool = (toolName, input, { signal, suggestions, decisionReason }) => {
        const requestId = randomUUID();
        const isQuestion = toolName === 'AskUserQuestion';
        const result = new Promise<PermissionResult>((resolve) => {
          pending.set(requestId, { kind: isQuestion ? 'question' : 'permission', input, suggestions, resolve });
        });
        signal.addEventListener('abort', () => {
          const entry = pending.get(requestId);
          if (!entry) return;
          pending.delete(requestId);
          entry.resolve({ behavior: 'deny', message: 'Request cancelled' });
          emit({ aborted: requestId }, [cancelled(requestId, 'Cancelled by Claude'), afterRequest()]);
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
        // Streaming events feed the live draft only; they are not stored (docs/PLAN.md §3).
        includePartialMessages: true,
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
      // After each turn: how full the context window is. `summary` answers from the last response's
      // usage and local estimates, with no extra API calls. A failure only means no meter this turn.
      const reportContext = async () => {
        try {
          const usage = await q.getContextUsage({ detail: 'summary' });
          if (ended) return;
          emit({ contextUsage: usage }, [
            { type: 'context', usedTokens: usage.totalTokens, maxTokens: usage.rawMaxTokens },
          ]);
        } catch {
          // Older Claude Code builds don't answer this request.
        }
      };

      const reader = (async () => {
        try {
          let draft = '';
          for await (const message of q) {
            if (message.type === 'stream_event') {
              const next = nextDraft(draft, message);
              if (next !== undefined) {
                draft = next;
                onDraft?.(draft);
              }
              continue;
            }
            let bodies = normalize(message);
            if (message.type === 'result') turnActive = false;
            if (interrupting && message.type === 'result') {
              interrupting = false;
              bodies = bodies
                .filter((body) => body.type !== 'error')
                .map((body) => (body.type === 'final' ? { ...body, result: 'interrupted' as const } : body));
            }
            emit(message, bodies);
            if (message.type === 'result') void reportContext();
          }
        } catch (error) {
          const text = error instanceof Error ? error.message : String(error);
          emit({ error: text }, [{ type: 'error', code: 'engine_failed', message: text, retryable: false }]);
        } finally {
          ended = true;
          queue.end();
          emit({ ended: true }, [{ type: 'status', status: 'stopped' }]);
        }
      })();

      const denyAll = (message: string) => {
        if (!pending.size) return;
        const ids = [...pending.keys()];
        for (const entry of pending.values()) entry.resolve({ behavior: 'deny', message });
        pending.clear();
        emit(
          { denyAll: ids },
          ids.map((id) => cancelled(id, message)),
        );
      };

      return {
        engineSessionId,
        async send(text) {
          if (ended) throw new Error('Engine session has ended');
          turnActive = true;
          queue.push({ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null });
          emit({ send: text }, [{ type: 'status', status: 'running' }]);
        },
        async interrupt() {
          denyAll('Interrupted by user');
          if (!turnActive || ended) return;
          interrupting = true;
          try {
            await q.interrupt();
          } catch (error) {
            interrupting = false;
            throw error;
          }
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
          emit({ answer: { requestId, response } }, [afterRequest()]);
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

/** Runs `work` with `process.env.CLAUDE_CONFIG_DIR` set to `dir` (or unset), then puts it back. */
export async function withConfigDir<T>(dir: string | undefined, work: () => Promise<T>): Promise<T> {
  const before = process.env.CLAUDE_CONFIG_DIR;
  const set = (value: string | undefined) => {
    if (value === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = value;
  };
  set(dir);
  try {
    return await work();
  } finally {
    set(before);
  }
}
