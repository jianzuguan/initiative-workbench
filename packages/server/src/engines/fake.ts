import type { EngineAdapter, EngineBatch, EngineSession } from './types.ts';

/**
 * A scripted engine for tests and for trying the UI without spending tokens.
 * Each message produces: running → a tool call and result → an echoed answer → success → idle.
 */
export function createFakeEngine(options: { delayMs?: number } = {}): EngineAdapter {
  const delay = () => new Promise((resolve) => setTimeout(resolve, options.delayMs ?? 0));
  return {
    id: 'fake',
    async start(spec, onBatch) {
      let turn = 0;
      const emit = (raw: Record<string, unknown>, bodies: EngineBatch['bodies']) => onBatch({ raw, bodies });
      emit({ kind: 'init' }, [{ type: 'status', status: 'idle' }]);
      const session: EngineSession = {
        engineSessionId: `fake-${spec.sessionId}`,
        async send(text) {
          turn += 1;
          const toolUseId = `tool-${turn}`;
          emit({ kind: 'running' }, [{ type: 'status', status: 'running' }]);
          await delay();
          emit({ kind: 'assistant', turn }, [
            { type: 'text', messageId: `m${turn}a`, text: 'Let me echo that back.', fromSubagent: false },
            { type: 'tool_call', toolUseId, name: 'Echo', input: { text }, fromSubagent: false },
          ]);
          await delay();
          emit({ kind: 'tool_result', turn }, [{ type: 'tool_result', toolUseId, output: text, isError: false }]);
          await delay();
          emit({ kind: 'assistant', turn }, [
            { type: 'text', messageId: `m${turn}b`, text: `You said: ${text}`, fromSubagent: false },
          ]);
          emit({ kind: 'result', turn }, [{ type: 'final', result: 'success', durationMs: 0 }]);
          emit({ kind: 'idle' }, [{ type: 'status', status: 'idle' }]);
        },
        async interrupt() {},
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
