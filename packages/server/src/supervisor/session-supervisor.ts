import type { Session, StoredEvent } from '@iw/shared';
import type { Db } from '../db/open.ts';
import type { EngineAdapter, EngineBatch, EngineSession } from '../engines/types.ts';
import { appendEvents } from '../store/events.ts';
import { getSession, updateSession } from '../store/sessions.ts';
import { nextStatus } from './status.ts';

export type SupervisorListener = {
  onEvents(events: StoredEvent[]): void;
  onSession(session: Session): void;
};

/** Owns one session's engine process: starts it on demand, stores its events, keeps status current. */
export class SessionSupervisor {
  private engineSession: EngineSession | undefined;
  private starting: Promise<EngineSession> | undefined;
  private session: Session;
  private readonly db: Db;
  private readonly engine: EngineAdapter;
  private readonly listener: SupervisorListener;

  constructor(db: Db, engine: EngineAdapter, session: Session, listener: SupervisorListener) {
    this.db = db;
    this.engine = engine;
    this.session = session;
    this.listener = listener;
  }

  async send(text: string): Promise<void> {
    this.record(undefined, [{ type: 'user_message', text }]);
    const engineSession = await this.ensureStarted();
    await engineSession.send(text);
  }

  async stop(): Promise<void> {
    const engineSession = this.engineSession;
    this.engineSession = undefined;
    this.starting = undefined;
    await engineSession?.stop();
  }

  private ensureStarted(): Promise<EngineSession> {
    if (this.engineSession) return Promise.resolve(this.engineSession);
    this.starting ??= this.engine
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
        (batch) => this.record(batch.raw, batch.bodies),
      )
      .then((engineSession) => {
        this.engineSession = engineSession;
        return engineSession;
      })
      .finally(() => {
        this.starting = undefined;
      });
    return this.starting;
  }

  private record(raw: EngineBatch['raw'] | undefined, bodies: EngineBatch['bodies']): void {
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
    if (raw !== undefined && bodies.some((b) => b.type === 'status' && b.status === 'stopped')) {
      this.engineSession = undefined;
    }
    const stored = appendEvents(this.db, this.session.id, {
      ...(raw === undefined ? {} : { raw: { engine: this.engine.id, json: raw } }),
      bodies,
    });
    if (stored.length) this.listener.onEvents(stored);
    const status = bodies.reduce(nextStatus, this.session.status);
    if (status !== this.session.status) this.setSession(updateSession(this.db, this.session.id, { status }));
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

  constructor(db: Db, engine: EngineAdapter, listener: SupervisorListener) {
    this.db = db;
    this.engine = engine;
    this.listener = listener;
  }

  get(sessionId: string): SessionSupervisor | undefined {
    const existing = this.supervisors.get(sessionId);
    if (existing) return existing;
    const session = getSession(this.db, sessionId);
    if (!session) return undefined;
    const supervisor = new SessionSupervisor(this.db, this.engine, session, this.listener);
    this.supervisors.set(sessionId, supervisor);
    return supervisor;
  }

  async stopAll(): Promise<void> {
    await Promise.all([...this.supervisors.values()].map((s) => s.stop()));
  }
}
