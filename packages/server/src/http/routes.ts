import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import {
  BranchSessionRequest,
  CreateSessionRequest,
  type Health,
  SendMessageRequest,
  type Session,
  SetSessionViewRequest,
} from '@iw/shared';
import { Hono } from 'hono';
import type { Db } from '../db/open.ts';
import type { ForkOptions } from '../engines/types.ts';
import { currentBranch } from '../git/branch.ts';
import type { RunGit } from '../git/worktrees.ts';
import { terminalStartFolder } from '../settings/start-folder.ts';
import {
  archiveSession,
  createBranch,
  keepBranch,
  restoreSession,
  turnEndMessage,
  turnOwner,
} from '../store/branch.ts';
import { listEvents } from '../store/events.ts';
import { findParent, folderFor, isArchived } from '../store/nodes.ts';
import { createSession, getSession, listSessions, nextOrder, siblingSessions } from '../store/sessions.ts';
import { getTerminalStartFolder } from '../store/settings.ts';
import { SessionBusy, type SupervisorRegistry } from '../supervisor/session-supervisor.ts';

export type RouteDeps = {
  db: Db;
  registry: SupervisorRegistry;
  health: Omit<Health, 'activity'>;
  /** How many terminal programs are running (`TerminalManager.running`). */
  runningTerminals(): number;
  /** Working directory for sessions under no node with a folder. */
  defaultCwd: string;
  /** Where top-level nodes get their working folders (`paths.initiatives`). */
  nodesRoot: string;
  /** The home folder: where terminals start unless Settings says otherwise. */
  home: string;
  /** A session was created or changed (branched, archived, kept). */
  onSessionCreated(session: Session): void;
  /** Copies an engine conversation into a new one (`EngineAdapter.fork`). */
  fork(engineSessionId: string, options: ForkOptions): Promise<string>;
  /** Ends a terminal session's shell (`TerminalManager.kill`). */
  killTerminal(sessionId: string): void;
  /** Runs git, to read the branch a session's folder is on. */
  git: RunGit;
};

const TURN_IN_FLIGHT = new Set<Session['status']>(['working', 'needs_input']);

export function apiRoutes(deps: RouteDeps): Hono {
  const api = new Hono();
  /** Sessions being forked right now: a message sent meanwhile would be in one copy but not the other. */
  const forking = new Set<string>();

  api.get('/health', (c) => {
    const chats = listSessions(deps.db).filter((s) => !s.archivedAt && TURN_IN_FLIGHT.has(s.status)).length;
    const health: Health = { ...deps.health, activity: { chats, terminals: deps.runningTerminals() } };
    return c.json(health);
  });

  api.get('/sessions', (c) => c.json(listSessions(deps.db)));

  api.post('/sessions', async (c) => {
    const parsed = CreateSessionRequest.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ error: parsed.error.message }, 400);
    const { title, kind = 'main', parentId = null } = parsed.data;
    if (parentId && !findParent(deps.db, parentId)) return c.json({ error: 'Unknown parent' }, 400);
    if (isArchived(deps.db, parentId)) return c.json({ error: 'That place is archived' }, 400);
    // A terminal starts in the folder from Settings (home by default), wherever it sits in the tree.
    // That folder is the user's own, so it is never created here: a missing one shows on the terminal.
    // Only a chat gives its top-level node a folder, so that folder takes the node's real name.
    const terminal = kind === 'terminal';
    const cwd = terminal
      ? terminalStartFolder(getTerminalStartFolder(deps.db), deps.home)
      : (folderFor(deps.db, parentId, deps.nodesRoot) ?? deps.defaultCwd);
    if (!terminal) mkdirSync(cwd, { recursive: true });
    const session = createSession(deps.db, {
      id: randomUUID(),
      // A terminal runs a shell, not an engine; its shell starts when the UI opens it.
      engine: terminal ? 'shell' : deps.health.engine,
      kind,
      title,
      cwd,
      parentId,
      order: nextOrder(siblingSessions(deps.db, parentId)),
    });
    deps.onSessionCreated(session);
    return c.json(session, 201);
  });

  api.get('/sessions/:id', (c) => {
    const session = getSession(deps.db, c.req.param('id'));
    return session ? c.json(session) : c.json({ error: 'Not found' }, 404);
  });

  api.get('/sessions/:id/git', async (c) => {
    const session = getSession(deps.db, c.req.param('id'));
    if (!session) return c.json({ error: 'Not found' }, 404);
    return c.json(await currentBranch(deps.git, session.cwd));
  });

  api.get('/sessions/:id/events', (c) => {
    const afterSeq = Number(c.req.query('afterSeq') ?? 0);
    return c.json(listEvents(deps.db, c.req.param('id'), Number.isFinite(afterSeq) ? afterSeq : 0));
  });

  api.post('/sessions/:id/messages', async (c) => {
    const supervisor = deps.registry.get(c.req.param('id'));
    if (!supervisor) return c.json({ error: 'Not found' }, 404);
    if (getSession(deps.db, c.req.param('id'))?.archivedAt) return c.json({ error: 'This session is archived' }, 409);
    if (forking.has(c.req.param('id'))) return c.json({ error: 'Branching this session; send again in a moment' }, 409);
    if (getSession(deps.db, c.req.param('id'))?.kind === 'terminal') {
      return c.json({ error: 'This is a terminal: type into it instead' }, 400);
    }
    if (getSession(deps.db, c.req.param('id'))?.view === 'terminal') {
      return c.json({ error: 'This chat is in its terminal view: type into it, or switch back to the chat' }, 409);
    }
    const parsed = SendMessageRequest.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ error: parsed.error.message }, 400);
    // The turn streams over the WebSocket; the request only confirms it was accepted.
    supervisor.send(parsed.data.text).catch((error: unknown) => console.error('send failed', error));
    return c.json({ accepted: true }, 202);
  });

  // Ends the current turn; the session stays ready for the next message.
  api.post('/sessions/:id/interrupt', async (c) => {
    const supervisor = deps.registry.get(c.req.param('id'));
    if (!supervisor) return c.json({ error: 'Not found' }, 404);
    await supervisor.interrupt();
    return c.json({ interrupted: true });
  });

  api.post('/sessions/:id/stop', async (c) => {
    const supervisor = deps.registry.get(c.req.param('id'));
    if (!supervisor) return c.json({ error: 'Not found' }, 404);
    await supervisor.stop();
    deps.killTerminal(c.req.param('id'));
    return c.json({ stopped: true });
  });

  // Switches a chat between the workbench's chat and Claude Code itself in a terminal, on the same
  // conversation. Back in the chat, whatever was typed in the terminal joins the chat's history.
  api.post('/sessions/:id/view', async (c) => {
    const id = c.req.param('id');
    const session = getSession(deps.db, id);
    const supervisor = deps.registry.get(id);
    if (!session || !supervisor) return c.json({ error: 'Not found' }, 404);
    const parsed = SetSessionViewRequest.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ error: parsed.error.message }, 400);
    if (session.archivedAt) return c.json({ error: 'This session is archived' }, 409);
    if (session.kind === 'terminal') return c.json({ error: 'A terminal has no chat view' }, 400);
    if (forking.has(id)) return c.json({ error: 'Branching this session; switch again in a moment' }, 409);
    // The supervisor knows whether a turn is running, so it decides whether the terminal may take over.
    try {
      if (parsed.data.view === 'terminal') return c.json(await supervisor.openTerminal());
      // End Claude Code first, so the transcript is read once nothing is writing it.
      deps.killTerminal(id);
      return c.json(await supervisor.closeTerminal());
    } catch (error) {
      if (error instanceof SessionBusy) return c.json({ error: error.message }, 409);
      throw error;
    }
  });

  // Forks the conversation into a child node, in the same working folder: at its current point, or
  // at the end of an earlier turn (`atSeq`), like Claude Code's /branch and "Fork session from here".
  api.post('/sessions/:id/branch', async (c) => {
    const parent = getSession(deps.db, c.req.param('id'));
    if (!parent) return c.json({ error: 'Not found' }, 404);
    const parsed = BranchSessionRequest.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: parsed.error.message }, 400);
    if (parent.archivedAt) return c.json({ error: 'This session is archived' }, 409);
    if (parent.kind === 'terminal') return c.json({ error: 'A terminal cannot be branched' }, 409);
    if (parent.view === 'terminal') return c.json({ error: 'Switch back to the chat view before branching' }, 409);
    if (TURN_IN_FLIGHT.has(parent.status)) {
      return c.json({ error: 'Wait for the turn to end, or stop it, before branching' }, 409);
    }
    if (!parent.engineSessionId) return c.json({ error: 'Nothing to branch yet: send a message first' }, 409);
    if (parent.engine !== deps.health.engine) {
      return c.json({ error: `This session ran on another engine (${parent.engine})` }, 409);
    }
    if (forking.has(parent.id)) return c.json({ error: 'This session is already being branched' }, 409);
    const { title = `${parent.title} (${parsed.data.temporary ? 'aside' : 'branch'})`, temporary, atSeq } = parsed.data;
    // An inherited turn is forked from the chat whose conversation holds it (see turnOwner).
    const source = atSeq === undefined ? parent : turnOwner(deps.db, parent, atSeq);
    if (!source.engineSessionId || source.engine !== deps.health.engine) {
      return c.json({ error: 'That turn was in a chat that ran on another engine' }, 409);
    }
    const at = atSeq === undefined ? {} : turnEndMessage(listEvents(deps.db, source.id), atSeq);
    if ('error' in at) return c.json({ error: at.error }, 400);
    forking.add(parent.id);
    let session: Session;
    try {
      // The title is saved in the engine's copy too, so its own session list shows the same name.
      const engineSessionId = await deps.fork(source.engineSessionId, { ...at, title });
      session = createBranch(deps.db, parent, { id: randomUUID(), engineSessionId, title, temporary, atSeq });
    } catch (error) {
      return c.json({ error: `Could not fork the conversation: ${(error as Error).message}` }, 502);
    } finally {
      forking.delete(parent.id);
    }
    deps.onSessionCreated(session);
    return c.json(session, 201);
  });

  // A temporary branch worth keeping.
  api.post('/sessions/:id/keep', (c) => {
    const session = getSession(deps.db, c.req.param('id'));
    if (!session) return c.json({ error: 'Not found' }, 404);
    if (session.kind !== 'temp') return c.json({ error: 'Only a temporary branch can be kept' }, 400);
    const kept = keepBranch(deps.db, session.id);
    deps.onSessionCreated(kept);
    return c.json(kept);
  });

  // Takes a session and its branches out of the tree and stops their processes. Nothing is deleted.
  api.post('/sessions/:id/archive', async (c) => {
    const id = c.req.param('id');
    if (!getSession(deps.db, id)) return c.json({ error: 'Not found' }, 404);
    const changed = archiveSession(deps.db, id, new Date().toISOString());
    await Promise.all(changed.map((s) => deps.registry.retire(s.id)));
    for (const s of changed) deps.killTerminal(s.id);
    for (const s of changed) deps.onSessionCreated(s);
    return c.json(changed);
  });

  api.post('/sessions/:id/unarchive', (c) => {
    const session = getSession(deps.db, c.req.param('id'));
    if (!session) return c.json({ error: 'Not found' }, 404);
    const parent = session.parentId ? getSession(deps.db, session.parentId) : undefined;
    if (parent?.archivedAt) return c.json({ error: 'Restore the session it sits under first' }, 409);
    const changed = restoreSession(deps.db, session.id);
    for (const s of changed) deps.onSessionCreated(s);
    return c.json(changed);
  });

  return api;
}
