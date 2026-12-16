import { type ClientMessage, ServerMessage, type Session, type StoredEvent } from '@iw/shared';

type Handlers = {
  onEvent(event: StoredEvent): void;
  onSession(session: Session): void;
  onDraft(sessionId: string, text: string): void;
  /** The organization changed: refetch the tree. */
  onTree(): void;
  /** Terminal output; `replay` is the whole recent history, so clear the screen first. */
  onTerminal?(sessionId: string, data: string, replay: boolean): void;
  onConnectionChange(connected: boolean): void;
};

/**
 * One WebSocket to the server, reconnecting with backoff. Remembers the last seq seen per
 * subscribed session and resubscribes from there after a reconnect, so nothing is missed or repeated.
 */
export function connectSocket(handlers: Handlers) {
  const lastSeq = new Map<string, number>();
  let socket: WebSocket | undefined;
  let retryMs = 500;
  let closed = false;

  const send = (message: ClientMessage) => {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  };

  const open = () => {
    const url = new URL('/ws', window.location.href);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    socket = new WebSocket(url);
    socket.onopen = () => {
      retryMs = 500;
      handlers.onConnectionChange(true);
      for (const [sessionId, afterSeq] of lastSeq) send({ type: 'subscribe', sessionId, afterSeq });
    };
    socket.onmessage = (message) => {
      const parsed = ServerMessage.safeParse(JSON.parse(String(message.data)));
      if (!parsed.success) return;
      const data = parsed.data;
      if (data.type === 'session') handlers.onSession(data.session);
      if (data.type === 'draft') handlers.onDraft(data.sessionId, data.text);
      if (data.type === 'tree') handlers.onTree();
      if (data.type === 'terminal_output') handlers.onTerminal?.(data.sessionId, data.data, data.replay);
      if (data.type === 'event') {
        const seen = lastSeq.get(data.event.sessionId);
        if (seen === undefined || data.event.seq <= seen) return;
        lastSeq.set(data.event.sessionId, data.event.seq);
        handlers.onEvent(data.event);
      }
    };
    socket.onclose = () => {
      handlers.onConnectionChange(false);
      if (closed) return;
      setTimeout(open, retryMs);
      retryMs = Math.min(retryMs * 2, 10_000);
    };
  };
  open();

  return {
    subscribe(sessionId: string) {
      if (lastSeq.has(sessionId)) return;
      lastSeq.set(sessionId, 0);
      send({ type: 'subscribe', sessionId, afterSeq: 0 });
    },
    /** Subscribes to a terminal, even if already subscribed, so the server replays its screen. */
    attachTerminal(sessionId: string) {
      lastSeq.set(sessionId, lastSeq.get(sessionId) ?? 0);
      send({ type: 'subscribe', sessionId, afterSeq: lastSeq.get(sessionId) ?? 0 });
    },
    terminalInput(sessionId: string, data: string) {
      send({ type: 'terminal_input', sessionId, data });
    },
    terminalResize(sessionId: string, cols: number, rows: number) {
      send({ type: 'terminal_resize', sessionId, cols, rows });
    },
    close() {
      closed = true;
      socket?.close();
    },
  };
}
