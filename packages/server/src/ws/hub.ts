import { ClientMessage, type ServerMessage, type Session, type StoredEvent } from '@iw/shared';

/** The parts of a WebSocket the hub uses, so tests can pass a fake. */
export type Socket = {
  send(data: string): void;
  on(event: 'message', listener: (data: unknown) => void): void;
  on(event: 'close', listener: () => void): void;
};

/**
 * Fans stored events out to subscribed UI clients.
 * Subscribing replays everything after `afterSeq` and joins the live stream in the same tick,
 * so a reconnecting client sees no gaps and no duplicates.
 */
export class Hub {
  private readonly clients = new Set<Socket>();
  private readonly subscribers = new Map<string, Set<Socket>>();
  private readonly listEvents: (sessionId: string, afterSeq: number) => StoredEvent[];

  constructor(listEvents: (sessionId: string, afterSeq: number) => StoredEvent[]) {
    this.listEvents = listEvents;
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
