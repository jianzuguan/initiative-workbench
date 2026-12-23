import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type FakeLine, transcriptFile } from './fake-cli.ts';
import type { AnswerPayload, EngineAdapter, EngineBatch, EngineSession, TranscriptEntry } from './types.ts';

/**
 * A scripted engine for tests and for trying the UI without spending tokens.
 * Each message produces: running → a tool call and result → an echoed answer, typed word by word
 * as a live draft → success → idle. An interrupt ends the turn at the next step as `interrupted`.
 * A message containing "[ask]" makes the tool call wait for a permission answer first.
 */
/** The most steps the live draft of one answer takes. */
export const DRAFT_STEPS = 6;
/** How many context-window tokens each fake turn adds. */
export const FAKE_CONTEXT_PER_TURN = 12_000;

/**
 * `transcripts`: the folder the fake command line (`fake-cli.ts`) saves its conversations in, so a
 * terminal view has something to resume and to bring back into the chat. Turns sent from the chat
 * are not saved there: the workbench already has them.
 */
export function createFakeEngine(options: { delayMs?: number; transcripts?: string } = {}): EngineAdapter {
  let forks = 0;
  /** Numbers Claude's messages across every conversation, so an id belongs to one conversation only. */
  let messages = 0;
  /**
   * The message ids each conversation holds, so a fork at a message it doesn't hold fails as the SDK's
   * does. A fork's copied messages get new ids there, so a new fork starts holding none we know of.
   */
  const conversations = new Map<string, Set<string>>();
  const transcripts = options.transcripts;
  const delay = () => new Promise((resolve) => setTimeout(resolve, options.delayMs ?? 0));
  return {
    id: 'fake',
    // Needs no sign-in, so the app never offers one.
    account: {
      login: null,
      status: async () => ({ signedIn: true, method: 'fake', email: null, note: null }),
    },
    async fork(engineSessionId, options) {
      const at = options?.upToMessageId;
      if (at && conversations.get(engineSessionId)?.has(at) === false) {
        throw new Error(`Message ${at} not found in session ${engineSessionId}`);
      }
      forks += 1;
      const id = `${engineSessionId}-fork-${forks}${at ? `-at-${at}` : ''}`;
      conversations.set(id, new Set());
      return id;
    },
    // Marks the text (without any tags around it) instead of rewriting it, so tests can see it went through the engine.
    async complete(request) {
      return `Polished: ${request.prompt.replace(/<\/?[a-z]+>/g, '').trim()}`;
    },
    async history({ id }) {
      if (!transcripts) return [];
      const file = transcriptFile(transcripts, id);
      if (!existsSync(file)) return [];
      return readFileSync(file, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line): TranscriptEntry => {
          const { uuid, role, text } = JSON.parse(line) as FakeLine;
          return {
            id: uuid,
            bodies: [
              role === 'user'
                ? { type: 'user_message', text }
                : { type: 'text', messageId: `${uuid}:0`, text, fromSubagent: false },
            ],
          };
        });
    },
    async cli({ id }) {
      if (!transcripts) throw new Error('The fake engine has no transcripts folder');
      return {
        name: 'Fake Claude Code',
        file: process.execPath,
        args: [join(import.meta.dirname, 'fake-cli.ts'), transcripts, id],
        env: process.env,
      };
    },
    async start(spec, onBatch, onDraft) {
      let turn = 0;
      let interrupted = false;
      let waiting: { requestId: string; resolve: (response: AnswerPayload | undefined) => void } | undefined;
      const emit = (raw: Record<string, unknown>, bodies: EngineBatch['bodies']) => onBatch({ raw, bodies });
      /** Waits one step; true if the turn was interrupted meanwhile (and has been ended). */
      const step = async () => {
        await delay();
        if (!interrupted) return false;
        emit({ kind: 'result', turn, interrupted: true }, [{ type: 'final', result: 'interrupted', durationMs: 0 }]);
        emit({ kind: 'idle' }, [{ type: 'status', status: 'idle' }]);
        return true;
      };
      emit({ kind: 'init' }, [{ type: 'status', status: 'idle' }]);
      const session: EngineSession = {
        // A resumed conversation keeps its id, as Claude Code's does.
        engineSessionId: spec.resume && !spec.resume.fork ? spec.resume.engineSessionId : `fake-${spec.sessionId}`,
        async send(text) {
          turn += 1;
          messages += 1;
          const n = messages;
          const held = conversations.get(session.engineSessionId) ?? new Set();
          conversations.set(session.engineSessionId, held.add(`m${n}a`).add(`m${n}b`));
          interrupted = false;
          const toolUseId = `tool-${turn}`;
          emit({ kind: 'running' }, [{ type: 'status', status: 'running' }]);
          if (await step()) return;
          emit({ kind: 'assistant', turn }, [
            { type: 'text', messageId: `m${n}a`, text: 'Let me echo that back.', fromSubagent: false },
            { type: 'tool_call', toolUseId, name: 'Echo', input: { text }, fromSubagent: false },
          ]);
          if (await step()) return;
          // "[ask]" in a message makes the tool call wait for permission, like Claude Code's prompts.
          let allowed = true;
          if (text.includes('[ask]')) {
            const requestId = `ask-${turn}`;
            const decision = new Promise<AnswerPayload | undefined>((resolve) => {
              waiting = { requestId, resolve };
            });
            emit({ kind: 'permission', turn }, [
              { type: 'permission', requestId, toolName: 'Echo', input: { text } },
              { type: 'status', status: 'requires_action' },
            ]);
            const response = await decision;
            waiting = undefined;
            if (!response) {
              emit({ kind: 'cancelled', requestId }, [
                { type: 'meta', kind: 'request_cancelled', data: { requestId, reason: 'Interrupted by user' } },
              ]);
            } else {
              emit({ kind: 'answered', requestId }, [{ type: 'status', status: 'running' }]);
            }
            allowed = response?.kind === 'permission' && response.decision === 'allow';
            if (await step()) return;
          }
          emit({ kind: 'tool_result', turn }, [
            { type: 'tool_result', toolUseId, output: allowed ? text : 'Denied', isError: !allowed },
          ]);
          const answer = allowed ? `You said: ${text}` : 'I was not allowed to echo that.';
          const words = answer.split(' ');
          // Word by word, but a long answer in at most DRAFT_STEPS steps so it doesn't take ages.
          const chunk = Math.ceil(words.length / DRAFT_STEPS);
          for (let i = chunk; i < words.length + chunk; i += chunk) {
            if (await step()) return;
            onDraft?.(words.slice(0, i).join(' '));
          }
          emit({ kind: 'assistant', turn }, [{ type: 'text', messageId: `m${n}b`, text: answer, fromSubagent: false }]);
          emit({ kind: 'result', turn }, [{ type: 'final', result: 'success', durationMs: 0 }]);
          emit({ kind: 'idle' }, [{ type: 'status', status: 'idle' }]);
          // As Claude Code reports after a turn: each fake turn fills 12,000 more of a 200,000 window.
          emit({ kind: 'context', turn }, [
            { type: 'context', usedTokens: FAKE_CONTEXT_PER_TURN * turn, maxTokens: 200_000 },
          ]);
        },
        async interrupt() {
          interrupted = true;
          waiting?.resolve(undefined);
        },
        async answer(requestId, response) {
          if (waiting?.requestId !== requestId) throw new Error(`No pending request ${requestId}`);
          waiting.resolve(response);
        },
        async setPermissionMode() {},
        async stop() {
          emit({ kind: 'stopped' }, [{ type: 'status', status: 'stopped' }]);
        },
      };
      return session;
    },
  };
}
