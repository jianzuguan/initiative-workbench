import type { EngineAdapter, EngineBatch, EngineSession } from './types.ts';

/**
 * A scripted engine for tests and for trying the UI without spending tokens.
 * Each message produces: running → a tool call and result → an echoed answer, typed word by word
 * as a live draft → success → idle. An interrupt ends the turn at the next step as `interrupted`.
 */
export function createFakeEngine(options: { delayMs?: number } = {}): EngineAdapter {
  let forks = 0;
  const delay = () => new Promise((resolve) => setTimeout(resolve, options.delayMs ?? 0));
  return {
    id: 'fake',
    async fork(engineSessionId) {
      forks += 1;
      return `${engineSessionId}-fork-${forks}`;
    },
    async start(spec, onBatch, onDraft) {
      let turn = 0;
      let interrupted = false;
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
        engineSessionId: `fake-${spec.sessionId}`,
        async send(text) {
          turn += 1;
          interrupted = false;
          const toolUseId = `tool-${turn}`;
          emit({ kind: 'running' }, [{ type: 'status', status: 'running' }]);
          if (await step()) return;
          emit({ kind: 'assistant', turn }, [
            { type: 'text', messageId: `m${turn}a`, text: 'Let me echo that back.', fromSubagent: false },
            { type: 'tool_call', toolUseId, name: 'Echo', input: { text }, fromSubagent: false },
          ]);
          if (await step()) return;
          emit({ kind: 'tool_result', turn }, [{ type: 'tool_result', toolUseId, output: text, isError: false }]);
          const answer = `You said: ${text}`;
          const words = answer.split(' ');
          for (let i = 1; i <= words.length; i++) {
            if (await step()) return;
            onDraft?.(words.slice(0, i).join(' '));
          }
          emit({ kind: 'assistant', turn }, [
            { type: 'text', messageId: `m${turn}b`, text: answer, fromSubagent: false },
          ]);
          emit({ kind: 'result', turn }, [{ type: 'final', result: 'success', durationMs: 0 }]);
          emit({ kind: 'idle' }, [{ type: 'status', status: 'idle' }]);
        },
        async interrupt() {
          interrupted = true;
        },
        async answer() {},
        async setPermissionMode() {},
        async stop() {
          emit({ kind: 'stopped' }, [{ type: 'status', status: 'stopped' }]);
        },
      };
      return session;
    },
  };
}
