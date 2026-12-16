import type { EngineEventBody } from '@iw/shared';

export type PermissionMode = 'default' | 'acceptEdits' | 'bypassPermissions' | 'plan' | 'dontAsk' | 'auto';

export type SessionSpec = {
  sessionId: string;
  cwd: string;
  additionalDirectories: string[];
  permissionMode: PermissionMode;
  model?: string;
  /** Resume an existing engine session, optionally as a fork into a new one. */
  resume?: { engineSessionId: string; fork?: { upToMessageId?: string } };
};

export type CompleteRequest = { system: string; prompt: string; model?: string };

export type AnswerPayload =
  | { kind: 'permission'; decision: 'allow' | 'deny'; message?: string; remember?: boolean }
  | { kind: 'question'; answers: Record<string, string> };

/** One message from the engine: the raw form (stored verbatim) and what it normalizes to. */
export type EngineBatch = { raw: unknown; bodies: EngineEventBody[] };

/** A running engine session. Everything above this interface is independent of how Claude runs. */
export interface EngineSession {
  readonly engineSessionId: string;
  send(text: string): Promise<void>;
  interrupt(): Promise<void>;
  answer(requestId: string, response: AnswerPayload): Promise<void>;
  setPermissionMode(mode: PermissionMode): Promise<void>;
  stop(): Promise<void>;
}

export interface EngineAdapter {
  readonly id: string;
  /**
   * `onDraft` gets the top-level text block Claude is typing, so far (`''` when a new block starts).
   * It is live only: the finished block arrives later as a `text` event.
   */
  /**
   * Copies a conversation into a new one without starting a process; returns the new engine id,
   * which `start` can then resume. Used to branch a session at its current point.
   */
  fork(engineSessionId: string): Promise<string>;
  /**
   * A one-off answer to a small text job (such as polishing a transcript): no tools, no settings
   * files, nothing saved as a session. Resolves to the reply's text.
   */
  complete(request: CompleteRequest): Promise<string>;
  start(
    spec: SessionSpec,
    onBatch: (batch: EngineBatch) => void,
    onDraft?: (text: string) => void,
  ): Promise<EngineSession>;
}
