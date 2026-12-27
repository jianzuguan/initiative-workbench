import type { ClaudeLogin, EngineEventBody } from '@iw/shared';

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

/** Whether the engine can reach Claude, as far as the engine itself knows. */
export type AccountStatus = { signedIn: boolean; method: string; email: string | null; note: string | null };

/**
 * A sign-in run by the engine's own login command. The app only shows its link and passes on the
 * code claude.ai gives; it never sees or keeps the login.
 */
export interface LoginControl {
  state(): ClaudeLogin;
  /** Starts a sign-in, unless one is already waiting. */
  start(): void;
  /** Gives the waiting sign-in the code from claude.ai; false when no sign-in is waiting. */
  sendCode(code: string): boolean;
  cancel(): void;
  /** Called whenever `state()` changes. */
  onChange(listener: () => void): void;
}

export interface EngineAccount {
  /** Never throws: an unknown status is reported as not signed in, with a note. */
  status(): Promise<AccountStatus>;
  /** Null when this engine is not signed in from the app (API key mode, the fake engine). */
  readonly login: LoginControl | null;
}

/** The engine's own command line, as `claude` runs it in a terminal. */
export type EngineCli = {
  /** The user's own install to run when there is one, e.g. `claude`. Left out: always `file`. */
  installed?: string;
  /** What to run otherwise, and its leading arguments. */
  file: string;
  args: string[];
  /** Environment variables it must not see. */
  unsetEnv: string[];
};

/** One conversation of the engine: its id and the folder it runs in. */
export type Conversation = { id: string; cwd: string };

/** One message of a conversation as the engine saved it, normalized. `id` is stable across reads. */
export type TranscriptEntry = { id: string; bodies: EngineEventBody[] };

export interface EngineAdapter {
  readonly id: string;
  /** Is the engine signed in to Claude, and a way to sign it in. Starting the server never needs it. */
  readonly account: EngineAccount;
  /**
   * `onDraft` gets the top-level text block Claude is typing, so far (`''` when a new block starts).
   * It is live only: the finished block arrives later as a `text` event.
   */
  /**
   * Copies a conversation into a new one without starting a process; returns the new engine id,
   * which `start` can then resume. Used to branch a session: at its current point, or up to and
   * including `upToMessageId` (an engine message id, as in a `text` event's `messageId`).
   * `title` names the copy in the engine's own session list.
   */
  fork(engineSessionId: string, options?: ForkOptions): Promise<string>;
  /**
   * A one-off answer to a small text job (such as polishing a transcript): no tools, no settings
   * files, nothing saved as a session. Resolves to the reply's text.
   */
  complete(request: CompleteRequest): Promise<string>;
  /**
   * The conversation as the engine has saved it, oldest first, including turns typed into its own
   * command line. Empty when there is none yet.
   */
  history(conversation: Conversation): Promise<TranscriptEntry[]>;
  readonly cli: EngineCli;
  /** The arguments that open its command line on this conversation: resume it, or start it with this id. */
  cliArgs(conversation: Conversation): Promise<string[]>;
  start(
    spec: SessionSpec,
    onBatch: (batch: EngineBatch) => void,
    onDraft?: (text: string) => void,
  ): Promise<EngineSession>;
}

export type ForkOptions = { upToMessageId?: string; title?: string };
