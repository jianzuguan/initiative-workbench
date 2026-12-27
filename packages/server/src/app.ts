import { existsSync } from 'node:fs';
import { createServer as createHttpServer, type Server } from 'node:http';
import { homedir } from 'node:os';
import { join, relative } from 'node:path';
import { getRequestListener } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { WebSocketServer } from 'ws';
import pkg from '../package.json' with { type: 'json' };
import type { Config } from './config.ts';
import type { Db } from './db/open.ts';
import type { EngineAdapter } from './engines/types.ts';
import { type RunGit, runGit } from './git/worktrees.ts';
import { runGh } from './github/gh.ts';
import { type GhRunner, PrPoller } from './github/pr-poller.ts';
import { accountRoutes } from './http/account.ts';
import { presentedToken, refuseRequest, tokenMatches } from './http/guard.ts';
import { ideasRoutes } from './http/ideas.ts';
import { inboxRoutes } from './http/inbox.ts';
import { organizationRoutes } from './http/organization.ts';
import { pluginRoutes } from './http/plugins.ts';
import { apiRoutes } from './http/routes.ts';
import { settingsRoutes } from './http/settings.ts';
import { templateRoutes } from './http/templates.ts';
import { voiceRoutes } from './http/voice.ts';
import { workspaceRoutes } from './http/workspaces.ts';
import { withoutResearchReview } from './inbox/research.ts';
import { inboxChanges } from './inbox/rules.ts';
import type { Paths } from './paths.ts';
import { listEvents } from './store/events.ts';
import { applyInboxChanges, expireAllRequests } from './store/inbox.ts';
import { archiveOnly } from './store/nodes.ts';
import { getSession, markInterruptedSessions, sessionsIn } from './store/sessions.ts';
import { engineConversation, SupervisorRegistry } from './supervisor/session-supervisor.ts';
import { watchClaudeSessions } from './terminals/claude-sessions.ts';
import { createPtySpawner } from './terminals/pty.ts';
import type { ShellIntegration } from './terminals/shell-integration.ts';
import { type SpawnPty, TerminalManager } from './terminals/terminal-manager.ts';
import { createWhisperTranscriber, fakeTranscriber, type Transcriber } from './voice/whisper.ts';
import { Hub } from './ws/hub.ts';

export type AppDeps = {
  config: Config;
  paths: Paths;
  db: Db;
  engine: EngineAdapter;
  uiDist?: string;
  gh?: GhRunner;
  /** Runs git for worktrees; defaults to the git on PATH. */
  git?: RunGit;
  /** Speech to text; defaults to whisper.cpp from config.json (a fixed sentence with the fake engine). */
  transcribe?: Transcriber;
  /** Starts terminal shells; defaults to real pseudo-terminals with this process's environment. */
  spawnPty?: SpawnPty;
  /** Opens the engine's command line in those shells; left out, terminals are plain shells. */
  shell?: ShellIntegration;
  /** The home folder, where terminals start by default; defaults to this user's. */
  home?: string;
  /** IW_SERVER_TOKEN: when set, every API request and WebSocket must carry it, and other machines may connect. */
  token?: string;
};

const SIGN_IN = 'Sign in with the server token';

/** Wires the HTTP API, WebSocket hub, supervisors and (if built) the UI into one Node server. */
export function createApp(deps: AppDeps): { server: Server; close(): Promise<void> } {
  markInterruptedSessions(deps.db);
  expireAllRequests(deps.db, new Date().toISOString());
  const terminals = new TerminalManager(
    deps.spawnPty ?? createPtySpawner(process.env),
    (id) => getSession(deps.db, id),
    { onOutput: (sessionId, data) => hub.broadcastTerminal(sessionId, data) },
    // Claude Code opens on the node's conversation in a new shell, once there is one.
    async (session) => deps.shell?.line(await deps.engine.cliArgs(engineConversation(session, deps.engine.id))),
  );
  const hub = new Hub((sessionId, afterSeq) => listEvents(deps.db, sessionId, afterSeq), terminals);
  const registry = new SupervisorRegistry(deps.db, deps.engine, {
    onEvents: (events, session) => {
      hub.broadcastEvents(events);
      const research = session.kind === 'research';
      const changes = withoutResearchReview(events.flatMap(inboxChanges), research);
      const changed = applyInboxChanges(deps.db, session.id, changes, new Date().toISOString());
      // A research session's progress shows on the card of the item it is researching.
      const reported = research && events.some((e) => e.body.type === 'final' || e.body.type === 'status');
      if (changed || reported) hub.broadcastInbox();
    },
    onSession: (session) => hub.broadcastSession(session),
    onDraft: (sessionId, text) => hub.broadcastDraft(sessionId, text),
  });

  const prPoller = new PrPoller(deps.db, deps.gh ?? runGh, () => hub.broadcastTree());
  prPoller.start(deps.config.prPollMinutes);

  const claudeSessions = watchClaudeSessions(deps.paths.claudeSessions, (nodeId, conversation) =>
    registry.get(nodeId)?.followTerminal(conversation),
  );
  /** Ends what runs in nodes that were just archived, and tells clients. Returns the chats and terminals among them. */
  const retire = async (nodeIds: string[]) => {
    const changed = sessionsIn(deps.db, nodeIds);
    await Promise.all(changed.map((s) => registry.retire(s.id)));
    for (const s of changed) {
      terminals.kill(s.id);
      hub.broadcastSession(s);
    }
    return changed;
  };

  const app = new Hono();
  const token = deps.token;
  app.use('/api/*', async (c, next) => {
    const refused = refuseRequest(
      {
        method: c.req.method,
        host: c.req.header('host'),
        origin: c.req.header('origin'),
        contentType: c.req.header('content-type'),
      },
      token !== undefined,
    );
    if (refused) return c.json({ error: refused }, 403);
    if (token !== undefined && !tokenMatches(token, presentedToken(c.req.header('authorization'), undefined))) {
      return c.json({ error: SIGN_IN }, 401);
    }
    await next();
  });
  app.route(
    '/api',
    apiRoutes({
      db: deps.db,
      registry,
      health: {
        ok: true,
        version: pkg.version,
        engine: deps.engine.id,
        authMode: deps.config.authMode,
        pid: process.pid,
      },
      defaultCwd: join(deps.paths.initiatives, 'unsorted'),
      nodesRoot: deps.paths.initiatives,
      home: deps.home ?? homedir(),
      fork: (engineSessionId, options) => deps.engine.fork(engineSessionId, options),
      killTerminal: (sessionId) => {
        // Its last report may not have been read yet.
        claudeSessions.check(sessionId);
        terminals.kill(sessionId);
      },
      git: deps.git ?? runGit,
      onSessionCreated: (session) => {
        hub.broadcastSession(session);
        hub.broadcastTree();
      },
    }),
  );
  app.route(
    '/api',
    organizationRoutes({
      db: deps.db,
      onTreeChanged: () => hub.broadcastTree(),
      refreshWorkItem: (id) => prPoller.refresh(id),
      retire,
      onSessionChanged: (session) => hub.broadcastSession(session),
    }),
  );
  app.route(
    '/api',
    inboxRoutes({
      db: deps.db,
      registry,
      engine: deps.engine.id,
      onInboxChanged: () => hub.broadcastInbox(),
      onSessionCreated: (session) => {
        hub.broadcastSession(session);
        hub.broadcastTree();
      },
    }),
  );
  app.route(
    '/api',
    voiceRoutes({
      db: deps.db,
      transcribe: deps.transcribe ?? transcriberFor(deps.config, deps.paths),
      complete: (system, prompt) => deps.engine.complete({ system, prompt, model: deps.config.voice.polishModel }),
    }),
  );
  app.route(
    '/api',
    workspaceRoutes({
      db: deps.db,
      git: deps.git ?? runGit,
      worktreesRoot: deps.paths.worktrees,
      archive: async (sessionIds) => {
        archiveOnly(deps.db, sessionIds, new Date().toISOString());
        return retire(sessionIds);
      },
      onTreeChanged: () => hub.broadcastTree(),
    }),
  );
  deps.engine.account.login?.onChange(() => hub.broadcastAccount());
  app.route('/api', accountRoutes({ account: deps.engine.account }));
  app.route('/api', templateRoutes({ db: deps.db }));
  app.route('/api', settingsRoutes({ db: deps.db, home: deps.home ?? homedir() }));
  app.route('/api', pluginRoutes({ db: deps.db, folder: deps.paths.plugins }));
  app.route('/api', ideasRoutes({ db: deps.db, onIdeasChanged: () => hub.broadcastIdeas() }));
  if (deps.uiDist && existsSync(deps.uiDist)) {
    const root = relative(process.cwd(), deps.uiDist) || '.';
    app.use('/*', serveStatic({ root }));
    app.get('/*', serveStatic({ root, path: 'index.html' }));
  }

  const server = createHttpServer(getRequestListener(app.fetch));
  // The browser offers `iw` plus `iw-token.<token>`; answer `iw` so the token is never echoed back.
  const wss = new WebSocketServer({
    noServer: true,
    handleProtocols: (protocols) => (protocols.has('iw') ? 'iw' : false),
  });
  server.on('upgrade', (request, socket, head) => {
    if (request.url !== '/ws') return socket.destroy();
    const refused = refuseRequest(
      { method: 'GET', host: request.headers.host, origin: request.headers.origin, contentType: undefined },
      token !== undefined,
    );
    if (refused) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    const presented = presentedToken(request.headers.authorization, request.headers['sec-websocket-protocol']);
    if (token !== undefined && !tokenMatches(token, presented)) {
      socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => hub.connect(ws));
  });

  return {
    server,
    async close() {
      prPoller.stop();
      deps.engine.account.login?.cancel();
      claudeSessions.close();
      terminals.killAll();
      await registry.stopAll();
      for (const client of wss.clients) client.terminate();
      wss.close();
      const closed = new Promise<void>((resolve) => server.close(() => resolve()));
      // close() waits for every open connection, including ones a browser opened ahead of time and
      // sent nothing on, which Node keeps until its request timeout. Everything is stopped by now.
      server.closeAllConnections();
      await closed;
    },
  };
}

/** whisper.cpp as configured, or a fixed sentence with the fake engine (tests and UI work, no microphone needed). */
function transcriberFor(config: Config, paths: Paths): Transcriber {
  if (config.engine === 'fake') return fakeTranscriber;
  return createWhisperTranscriber({
    binary: config.voice.whisperBinary,
    model: config.voice.model ?? join(paths.whisper, 'ggml-base.en.bin'),
    language: config.voice.language,
    tmpDir: paths.voiceTmp,
  });
}
