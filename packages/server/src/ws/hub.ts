import { ClientMessage, type ServerMessage, type Session, type StoredEvent } from '@iw/shared';

/** The parts of a WebSocket the hub uses, so tests can pass a fake. */
export type Socket = {
  send(data: string): void;
  on(event: 'message', listener: (data: unknown) => void): void;
  on(event: 'close', listener: () => void): void;
};

/** What the hub needs from the terminal manager. */
export type TerminalPort = {
  attach(sessionId: string): string | undefined;
  write(sessionId: string, data: string): void;
  resize(sessionId: string, cols: number, rows: number): void;
};

/**
 * Fans stored events out to subscribed UI clients.
 * Subscribing replays everything after `afterSeq` and joins the live stream in the same tick,
 * so a reconnecting client sees no gaps and no duplicates. For a terminal session, subscribing
 * also starts its shell and replays its recent output.
 */
export class Hub {
  private readonly clients = new Set<Socket>();
  private readonly subscribers = new Map<string, Set<Socket>>();
  private readonly listEvents: (sessionId: string, afterSeq: number) => StoredEvent[];
  private readonly terminals: TerminalPort | undefined;

  constructor(listEvents: (sessionId: string, afterSeq: number) => StoredEvent[], terminals?: TerminalPort) {
    this.listEvents = listEvents;
    this.terminals = terminals;
  }

  connect(socket: Socket): void {
    this.clients.add(socket);
    socket.on('message', (data) => this.receive(socket, data));
    socket.on('close', () => {
      this.clients.delete(socket);
      for (const set of this.subscribers.values()) set.delete(socket);
    });
  }

  broadcastEvents(events: StoredEvent[]): void {
    for (const event of events) {
      for (const socket of this.subscribers.get(event.sessionId) ?? []) send(socket, { type: 'event', event });
    }
  }

  broadcastSession(session: Session): void {
    for (const socket of this.clients) send(socket, { type: 'session', session });
  }

  /** Sends what Claude is typing to the session's subscribers. Not stored, so not replayed. */
  broadcastDraft(sessionId: string, text: string): void {
    for (const socket of this.subscribers.get(sessionId) ?? []) send(socket, { type: 'draft', sessionId, text });
  }

  /** A terminal's new output, to the clients watching it. */
  broadcastTerminal(sessionId: string, data: string): void {
    for (const socket of this.subscribers.get(sessionId) ?? []) {
      send(socket, { type: 'terminal_output', sessionId, data, replay: false });
    }
  }

  /** Tells every client the inbox changed. Clients refetch `GET /api/inbox`. */
  broadcastInbox(): void {
    for (const socket of this.clients) send(socket, { type: 'inbox' });
  }

  /** Tells every client the ideas changed. Clients refetch `GET /api/ideas`. */
  broadcastIdeas(): void {
    for (const socket of this.clients) send(socket, { type: 'ideas' });
  }

  /** Tells every client Claude's sign-in changed. Clients refetch `GET /api/account`. */
  broadcastAccount(): void {
    for (const socket of this.clients) send(socket, { type: 'account' });
  }

  /** Tells every client the organization changed. Clients refetch `GET /api/tree`. */
  broadcastTree(): void {
    for (const socket of this.clients) send(socket, { type: 'tree' });
  }

  private receive(socket: Socket, data: unknown): void {
    const parsed = ClientMessage.safeParse(safeJson(String(data)));
    if (!parsed.success) {
      send(socket, { type: 'error', message: 'Invalid message' });
      return;
    }
    const message = parsed.data;
    if (message.type === 'unsubscribe') {
      this.subscribers.get(message.sessionId)?.delete(socket);
      return;
    }
    if (message.type === 'terminal_input') {
      this.terminals?.write(message.sessionId, message.data);
      return;
    }
    if (message.type === 'terminal_resize') {
      this.terminals?.resize(message.sessionId, message.cols, message.rows);
      return;
    }
    const history = this.terminals?.attach(message.sessionId);
    if (history !== undefined) {
      send(socket, { type: 'terminal_output', sessionId: message.sessionId, data: history, replay: true });
    }
    for (const event of this.listEvents(message.sessionId, message.afterSeq)) send(socket, { type: 'event', event });
    const set = this.subscribers.get(message.sessionId) ?? new Set();
    set.add(socket);
    this.subscribers.set(message.sessionId, set);
  }
}

function send(socket: Socket, message: ServerMessage): void {
  socket.send(JSON.stringify(message));
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
