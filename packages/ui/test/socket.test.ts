import type { ServerMessage, StoredEvent } from '@iw/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectSocket } from '../src/api/socket.ts';
import { saveToken } from '../src/api/token.ts';
import { memoryStorage } from './memory-storage.ts';

/** Minimal stand-in for the browser WebSocket; tests drive it by hand. */
class FakeWebSocket {
  static readonly OPEN = 1;
  static instances: FakeWebSocket[] = [];
  readyState = 0;
  sent: unknown[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((message: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  readonly url: string;
  readonly protocols: string[];

  constructor(url: URL, protocols: string[]) {
    this.url = String(url);
    this.protocols = protocols;
    FakeWebSocket.instances.push(this);
  }
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.readyState = 3;
    this.onclose?.();
  }
  open() {
    this.readyState = FakeWebSocket.OPEN;
    this.onopen?.();
  }
  receive(message: ServerMessage) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
  drop() {
    this.readyState = 3;
    this.onclose?.();
  }
}

const event = (sessionId: string, seq: number): ServerMessage => ({
  type: 'event',
  event: { sessionId, seq, createdAt: 'now', body: { type: 'user_message', text: String(seq) } },
});

const latest = () => FakeWebSocket.instances.at(-1) as FakeWebSocket;

function connect() {
  const events: StoredEvent[] = [];
  const connection: boolean[] = [];
  const drafts: [string, string][] = [];
  const terminal: [string, string, boolean][] = [];
  let trees = 0;
  let inboxes = 0;
  const socket = connectSocket({
    onEvent: (e) => events.push(e),
    onSession: () => {},
    onDraft: (sessionId, text) => drafts.push([sessionId, text]),
    onTree: () => {
      trees += 1;
    },
    onConnectionChange: (c) => connection.push(c),
    onTerminal: (sessionId, data, replay) => terminal.push([sessionId, data, replay]),
    onInbox: () => {
      inboxes += 1;
    },
  });
  return { socket, events, connection, drafts, terminal, trees: () => trees, inboxes: () => inboxes };
}

describe('connectSocket', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeWebSocket.instances = [];
    vi.stubGlobal('WebSocket', FakeWebSocket);
    vi.stubGlobal('window', { location: { href: 'https://workbench.test/app' } });
    vi.stubGlobal('localStorage', memoryStorage());
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('connects to /ws on the same host, upgrading https to wss', () => {
    connect();
    expect(latest().url).toBe('wss://workbench.test/ws');
  });

  it('drops duplicate and old events, and ignores sessions it did not subscribe to', () => {
    const { socket, events } = connect();
    latest().open();
    socket.subscribe('s1');
    for (const message of [event('s1', 1), event('s1', 2), event('s1', 2), event('s1', 1), event('s2', 1)]) {
      latest().receive(message);
    }
    expect(events.map((e) => `${e.sessionId}:${e.seq}`)).toEqual(['s1:1', 's1:2']);
  });

  it('reconnects with backoff and resubscribes from the last seq seen', () => {
    const { socket, events, connection } = connect();
    latest().open();
    socket.subscribe('s1');
    latest().receive(event('s1', 1));
    latest().receive(event('s1', 2));

    latest().drop();
    expect(FakeWebSocket.instances).toHaveLength(1);
    vi.advanceTimersByTime(500);
    expect(FakeWebSocket.instances).toHaveLength(2);

    // Second drop before opening: backoff doubles.
    latest().drop();
    vi.advanceTimersByTime(999);
    expect(FakeWebSocket.instances).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(FakeWebSocket.instances).toHaveLength(3);

    latest().open();
    expect(latest().sent).toEqual([{ type: 'subscribe', sessionId: 's1', afterSeq: 2 }]);
    latest().receive(event('s1', 2));
    latest().receive(event('s1', 3));
    expect(events.map((e) => e.seq)).toEqual([1, 2, 3]);
    expect(connection).toEqual([true, false, false, true]);
  });

  it('subscribes once per session and stops reconnecting after close', () => {
    const { socket } = connect();
    latest().open();
    socket.subscribe('s1');
    socket.subscribe('s1');
    expect(latest().sent).toEqual([{ type: 'subscribe', sessionId: 's1', afterSeq: 0 }]);
    socket.close();
    expect(latest().readyState).toBe(3);
    vi.advanceTimersByTime(60_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it('passes drafts on', () => {
    const { drafts } = connect();
    latest().open();
    latest().receive({ type: 'tree' });
    latest().receive({ type: 'draft', sessionId: 's1', text: 'Hel' });
    expect(drafts).toEqual([['s1', 'Hel']]);
  });

  it('connects with ws: on plain http', () => {
    vi.stubGlobal('window', { location: { href: 'http://127.0.0.1:4317/' } });
    connect();
    expect(latest().url).toBe('ws://127.0.0.1:4317/ws');
  });

  it('offers the saved server token as a subprotocol, read again on every reconnect', () => {
    connect();
    expect(latest().protocols).toEqual([]);
    saveToken('t'.repeat(32));
    latest().drop();
    vi.advanceTimersByTime(500);
    expect(latest().protocols).toEqual(['iw', `iw-token.${'t'.repeat(32)}`]);
  });

  it('passes session updates on, and ignores messages that do not match the contract', () => {
    const sessions: unknown[] = [];
    const events: unknown[] = [];
    connectSocket({
      onEvent: (e) => events.push(e),
      onSession: (s) => sessions.push(s),
      onDraft: () => {},
      onTree: () => {},
      onConnectionChange: () => {},
    });
    latest().open();
    const session = {
      id: 's1',
      title: 't',
      engine: 'fake',
      engineSessionId: null,
      cwd: '/tmp',
      status: 'idle',
      createdAt: 'now',
      forkedFromSeq: null,
      workItemId: null,
      kind: 'main',
      forkedFromId: null,
      hasConversation: true,
      archivedAt: null,
      view: 'chat',
    };
    latest().receive({ type: 'session', session } as ServerMessage);
    latest().onmessage?.({ data: JSON.stringify({ type: 'session' }) });
    latest().receive({ type: 'error', message: 'nope' });
    expect(sessions).toEqual([session]);
    expect(events).toEqual([]);
  });

  it('waits for the socket to open before subscribing', () => {
    const { socket } = connect();
    socket.subscribe('s1');
    expect(latest().sent).toEqual([]);
    latest().open();
    expect(latest().sent).toEqual([{ type: 'subscribe', sessionId: 's1', afterSeq: 0 }]);
  });

  it('tells the app when the tree changed', () => {
    const { trees, inboxes } = connect();
    latest().open();
    latest().receive({ type: 'session', session: { id: 'x' } } as ServerMessage);
    latest().receive({ type: 'error', message: 'nope' });
    expect(trees()).toBe(0);
    latest().receive({ type: 'tree' });
    expect(trees()).toBe(1);
    expect(inboxes()).toBe(0);
    latest().receive({ type: 'inbox' });
    expect(inboxes()).toBe(1);
  });

  it("tells the app when Claude's sign-in changed", () => {
    const accounts: number[] = [];
    const ideas: number[] = [];
    connectSocket({
      onIdeas: () => ideas.push(1),
      onEvent: () => {},
      onSession: () => {},
      onDraft: () => {},
      onTree: () => {},
      onConnectionChange: () => {},
      onAccount: () => accounts.push(1),
    });
    latest().open();
    latest().receive({ type: 'ideas' });
    expect([ideas.length, accounts.length]).toEqual([1, 0]);
    latest().receive({ type: 'account' });
    expect([ideas.length, accounts.length]).toEqual([1, 1]);
  });

  it('attaches to a terminal every time, sends keystrokes and sizes, and passes output on', () => {
    const { socket, terminal } = connect();
    latest().open();
    socket.terminalResize('t', 100, 30);
    socket.attachTerminal('t');
    socket.attachTerminal('t');
    socket.terminalInput('t', 'ls\r');
    expect(latest().sent).toEqual([
      { type: 'terminal_resize', sessionId: 't', cols: 100, rows: 30 },
      { type: 'subscribe', sessionId: 't', afterSeq: 0 },
      { type: 'subscribe', sessionId: 't', afterSeq: 0 },
      { type: 'terminal_input', sessionId: 't', data: 'ls\r' },
    ]);
    latest().receive({ type: 'terminal_output', sessionId: 't', data: 'screen', replay: true });
    latest().receive({ type: 'terminal_output', sessionId: 't', data: 'more', replay: false });
    expect(terminal).toEqual([
      ['t', 'screen', true],
      ['t', 'more', false],
    ]);
    // After a reconnect the terminal is subscribed again, so its screen is replayed.
    latest().drop();
    vi.advanceTimersByTime(500);
    latest().open();
    expect(latest().sent).toEqual([
      { type: 'terminal_resize', sessionId: 't', cols: 100, rows: 30 },
      { type: 'subscribe', sessionId: 't', afterSeq: 0 },
    ]);
    // Once its screen closes, it is unsubscribed and left alone after reconnects.
    socket.detachTerminal('t');
    expect(latest().sent.at(-1)).toEqual({ type: 'unsubscribe', sessionId: 't' });
    latest().drop();
    vi.advanceTimersByTime(1000);
    latest().open();
    expect(latest().sent).toEqual([]);
  });

  it('keeps a chat subscribed when its terminal view closes, and goes on from where it was', () => {
    const { socket, events } = connect();
    latest().open();
    socket.subscribe('c');
    latest().receive(event('c', 1));
    socket.terminalResize('c', 90, 20);
    socket.attachTerminal('c');
    socket.detachTerminal('c');
    socket.subscribe('c');
    expect(latest().sent).toEqual([
      { type: 'subscribe', sessionId: 'c', afterSeq: 0 },
      { type: 'terminal_resize', sessionId: 'c', cols: 90, rows: 20 },
      { type: 'subscribe', sessionId: 'c', afterSeq: 1 },
    ]);
    expect(events).toHaveLength(1);
    // After a reconnect it carries on from its last event, at no terminal size.
    latest().drop();
    vi.advanceTimersByTime(500);
    latest().open();
    expect(latest().sent).toEqual([{ type: 'subscribe', sessionId: 'c', afterSeq: 1 }]);
  });
});
