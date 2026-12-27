import type { EngineEventBody, Session, StoredEvent } from '@iw/shared';
import type { Db } from '../db/open.ts';
import type { AnswerPayload, Conversation, EngineAdapter, EngineBatch, EngineSession } from '../engines/types.ts';
import { appendEvents } from '../store/events.ts';
import { getSession, getTerminalMark, updateSession } from '../store/sessions.ts';
import { nextStatus } from './status.ts';
import { terminalTurns } from './terminal-turns.ts';

export type SupervisorListener = {
  /** Newly stored events of one session, with that session as it stands. */
  onEvents(events: StoredEvent[], session: Session): void;
  onSession(session: Session): void;
  /** The text Claude is typing in a session right now; `''` clears it. Live only, never stored. */
  onDraft?(sessionId: string, text: string): void;
};

export type SupervisorOptions = {
  /** How long an interrupted turn may take to end before the engine process is closed. */
  interruptGraceMs?: number;
};

const TURN_IN_FLIGHT = new Set<Session['status']>(['working', 'needs_input']);

/**
 * The engine conversation of a session, as chat or terminal: the one this engine already has, or
 * else a new one under the session's own id (the id the engine is given when the chat starts it).
 */
export function engineConversation(session: Session, engineId: string): Conversation {
  const { engineSessionId, engine, id, cwd } = session;
  return { id: engineSessionId && engine === engineId ? engineSessionId : id, cwd };
}

/** A request that can't be done in the session's current state (HTTP 409). */
export class SessionBusy extends Error {}

/** Owns one session's engine process: starts it on demand, stores its events, keeps status current. */
export class SessionSupervisor {
  private engineSession: EngineSession | undefined;
  private starting: Promise<EngineSession> | undefined;
  private session: Session;
  private draft = '';
  /** Counts turns, so a late interrupt fallback can tell its turn has already been replaced. */
  private turn = 0;
  /** The current engine process. `muted` once the supervisor has ended its turn itself. */
  private run: { muted: boolean } | undefined;
  /** Bumped by stop(), so a start that finishes afterwards knows it is no longer wanted. */
  private generation = 0;
  private readonly db: Db;
  private readonly engine: EngineAdapter;
  private readonly listener: SupervisorListener;
  private readonly interruptGraceMs: number;

  constructor(
    db: Db,
    engine: EngineAdapter,
    session: Session,
    listener: SupervisorListener,
    options: SupervisorOptions = {},
  ) {
    this.db = db;
    this.engine = engine;
    this.session = session;
    this.listener = listener;
    this.interruptGraceMs = options.interruptGraceMs ?? 5000;
  }

  async send(text: string): Promise<void> {
    if (this.session.view === 'terminal') throw new SessionBusy('Turn the terminal into a chat to send from here');
    this.turn += 1;
    this.record(undefined, [{ type: 'user_message', text }]);
    const engineSession = await this.ensureStarted();
    await engineSession.send(text);
  }

  /**
   * Stops the current turn and keeps the process for the next message. If the turn hasn't ended
   * within the grace period, the process is closed: the turn is recorded as interrupted and the
   * next message resumes the conversation.
   */
  async interrupt(): Promise<void> {
    const engineSession = this.engineSession;
    const run = this.run;
    if (!engineSession || !run || !TURN_IN_FLIGHT.has(this.session.status)) return;
    const turn = this.turn;
    setTimeout(() => {
      if (this.turn !== turn || this.run !== run || !TURN_IN_FLIGHT.has(this.session.status)) return;
      this.record(undefined, [{ type: 'final', result: 'interrupted' }]);
      // Whatever the old process still says about this turn (a late result, a close error) is moot now.
      run.muted = true;
      this.stop().catch((error: unknown) => console.error('stop after interrupt failed', error));
    }, this.interruptGraceMs).unref?.();
    // A failed interrupt is left to the fallback above, which always ends the turn.
    await engineSession.interrupt().catch((error: unknown) => console.error('interrupt failed', error));
  }

  /** Answers a question or permission request the running process is waiting on. */
  async answer(requestId: string, response: AnswerPayload): Promise<void> {
    if (!this.engineSession) throw new Error('The session is not running');
    await this.engineSession.answer(requestId, response);
  }

  async stop(): Promise<void> {
    const engineSession = this.engineSession;
    this.engineSession = undefined;
    this.starting = undefined;
    // A process still starting is stopped as soon as it is up (see ensureStarted).
    this.generation += 1;
    await engineSession?.stop();
  }

  /**
   * Turns the chat into a terminal, for the engine's own command line to carry on in: closes the
   * engine process, so only one program writes the conversation, and notes where its transcript
   * ends, so turning back into a chat brings in only what was typed there.
   */
  async openTerminal(): Promise<Session> {
    if (this.session.view === 'terminal') return this.session;
    if (TURN_IN_FLIGHT.has(this.session.status)) {
      throw new SessionBusy('Wait for the turn to end, or stop it, before turning the chat into a terminal');
    }
    await this.stop();
    const entries = await this.engine.history(this.conversation());
    this.setSession(
      updateSession(this.db, this.session.id, { view: 'terminal', terminalMark: entries.at(-1)?.id ?? '' }),
    );
    return this.session;
  }

  /**
   * Turns the terminal (which the caller has ended) into a chat: adds the turns typed there to the
   * chat's history, and from then on resumes the same conversation.
   */
  async closeTerminal(): Promise<Session> {
    if (this.session.view !== 'terminal') return this.session;
    const conversation = this.conversation();
    const entries = await this.engine.history(conversation);
    const mark = getTerminalMark(this.db, this.session.id) ?? '';
    // A chat that had not started yet may have been started from the terminal, under its own id.
    const started =
      entries.length > 0 && this.session.engineSessionId !== conversation.id
        ? { engineSessionId: conversation.id, engine: this.engine.id }
        : {};
    this.setSession(updateSession(this.db, this.session.id, { view: 'chat', terminalMark: null, ...started }));
    const bodies = terminalTurns(entries, mark);
    if (bodies.length) this.record({ terminal: { from: mark, to: entries.at(-1)?.id } }, bodies);
    return this.session;
  }

  /**
   * Claude Code in this terminal is on this conversation, in this folder: remember it, so the terminal can become a
   * chat. One the chat already had keeps its mark; in another, everything is new to the chat.
   */
  followTerminal({ id, cwd }: Conversation): void {
    const { view, engineSessionId, engine } = this.session;
    if (view !== 'terminal' || (engineSessionId === id && engine === this.engine.id)) return;
    this.setSession(
      updateSession(this.db, this.session.id, {
        engineSessionId: id,
        engine: this.engine.id,
        cwd,
        terminalMark: '',
      }),
    );
  }

  private conversation(): Conversation {
    return engineConversation(this.session, this.engine.id);
  }

  private ensureStarted(): Promise<EngineSession> {
    if (this.engineSession) return Promise.resolve(this.engineSession);
    if (this.starting) return this.starting;
    const run = { muted: false };
    const generation = this.generation;
    // The newest process is the current one from the moment it starts, so whatever an older one
    // says late (its own "stopped", say) can't change the session or expire the new one's requests.
    this.run = run;
    this.starting = this.engine
      .start(
        {
          sessionId: this.session.id,
          cwd: this.session.cwd,
          additionalDirectories: [],
          permissionMode: 'default',
          // Resume only a conversation this engine wrote (not, say, a fake-engine id after switching engines).
          ...(this.session.engineSessionId && this.session.engine === this.engine.id
            ? { resume: { engineSessionId: this.session.engineSessionId } }
            : {}),
        },
        (batch) => {
          const bodies =
            run !== this.run ? [] : run.muted ? batch.bodies.filter((b) => b.type === 'status') : batch.bodies;
          this.record(batch.raw, bodies, run);
        },
        (text) => {
          if (!run.muted) this.setDraft(text);
        },
      )
      .then(async (engineSession) => {
        if (generation !== this.generation) {
          run.muted = true;
          await engineSession.stop();
          throw new Error('The session was stopped while its engine was starting');
        }
        this.engineSession = engineSession;
        return engineSession;
      })
      .finally(() => {
        this.starting = undefined;
      });
    return this.starting;
  }

  private record(raw: EngineBatch['raw'] | undefined, bodies: EngineBatch['bodies'], run?: { muted: boolean }): void {
    // Save the engine's conversation id only once a turn has finished, so the transcript exists:
    // resuming an id whose first run failed before writing anything would fail forever.
    const id = this.engineSession?.engineSessionId;
    if (
      id &&
      bodies.some((b) => b.type === 'final') &&
      (this.session.engineSessionId !== id || this.session.engine !== this.engine.id)
    ) {
      this.setSession(updateSession(this.db, this.session.id, { engineSessionId: id, engine: this.engine.id }));
    }
    // The engine process ended (crash, exit or stop): drop it so the next send starts or resumes a new one.
    // An old process ending after a new one started must not drop the new one.
    if (run === this.run && bodies.some((b) => b.type === 'status' && b.status === 'stopped')) {
      this.engineSession = undefined;
    }
    const stored = appendEvents(this.db, this.session.id, {
      ...(raw === undefined ? {} : { raw: { engine: this.engine.id, json: raw } }),
      bodies,
    });
    if (stored.length) this.listener.onEvents(stored, this.session);
    // The finished text (or the end of the turn) replaces whatever was being typed.
    const ends = (b: EngineEventBody) =>
      (b.type === 'text' && !b.fromSubagent) || b.type === 'final' || (b.type === 'status' && b.status === 'stopped');
    if (bodies.some(ends)) {
      this.setDraft('');
    }
    const status = bodies.reduce(nextStatus, this.session.status);
    if (status !== this.session.status) this.setSession(updateSession(this.db, this.session.id, { status }));
  }

  private setDraft(text: string): void {
    if (text === this.draft) return;
    this.draft = text;
    this.listener.onDraft?.(this.session.id, text);
  }

  private setSession(session: Session): void {
    this.session = session;
    this.listener.onSession(session);
  }
}

/** One supervisor per session, created the first time the session is used. */
export class SupervisorRegistry {
  private readonly supervisors = new Map<string, SessionSupervisor>();
  private readonly db: Db;
  private readonly engine: EngineAdapter;
  private readonly listener: SupervisorListener;
  private readonly options: SupervisorOptions;

  constructor(db: Db, engine: EngineAdapter, listener: SupervisorListener, options: SupervisorOptions = {}) {
    this.db = db;
    this.engine = engine;
    this.listener = listener;
    this.options = options;
  }

  get(sessionId: string): SessionSupervisor | undefined {
    const existing = this.supervisors.get(sessionId);
    if (existing) return existing;
    const session = getSession(this.db, sessionId);
    if (!session) return undefined;
    const supervisor = new SessionSupervisor(this.db, this.engine, session, this.listener, this.options);
    this.supervisors.set(sessionId, supervisor);
    return supervisor;
  }

  /** Stops a session's process and forgets its supervisor (it is archived). */
  async retire(sessionId: string): Promise<void> {
    const supervisor = this.supervisors.get(sessionId);
    this.supervisors.delete(sessionId);
    await supervisor?.stop();
  }

  async stopAll(): Promise<void> {
    await Promise.all([...this.supervisors.values()].map((s) => s.stop()));
  }
}
