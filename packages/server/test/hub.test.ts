import type { ServerMessage, Session, StoredEvent } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { Hub, type Socket } from '../src/ws/hub.ts';

function fakeSocket() {
  const listeners: Record<string, (data?: unknown) => void> = {};
  const received: ServerMessage[] = [];
  const socket: Socket = {
    send: (data) => received.push(JSON.parse(data)),
    on: (event: string, listener: (data?: unknown) => void) => {
      listeners[event] = listener;
    },
  };
  return { socket, received, emit: (event: string, data?: unknown) => listeners[event]?.(data) };
}

const event = (seq: number): StoredEvent => ({
  sessionId: 's1',
  seq,
  createdAt: 'now',
  body: { type: 'user_message', text: String(seq) },
});

describe('Hub terminals', () => {
  function setup() {
    const calls: string[] = [];
    const hub = new Hub(() => [], {
      attach: (id) => (id === 't' ? 'old output' : undefined),
      write: (id, data) => calls.push(`write ${id} ${data}`),
      resize: (id, cols, rows) => calls.push(`resize ${id} ${cols}x${rows}`),
    });
    const client = fakeSocket();
    hub.connect(client.socket);
    const say = (message: object) => client.emit('message', JSON.stringify(message));
    return { hub, calls, client, say };
  }

  it('replays a terminal’s recent output on subscribe, then streams new output', () => {
    const { hub, client, say } = setup();
    say({ type: 'subscribe', sessionId: 't', afterSeq: 0 });
    hub.broadcastTerminal('t', 'new');
    hub.broadcastTerminal('other', 'not mine');
    expect(client.received).toEqual([
      { type: 'terminal_output', sessionId: 't', data: 'old output', replay: true },
      { type: 'terminal_output', sessionId: 't', data: 'new', replay: false },
    ]);
  });

  it('sends no terminal output when subscribing to a Claude session', () => {
    const { client, say } = setup();
    say({ type: 'subscribe', sessionId: 'claude', afterSeq: 0 });
    expect(client.received).toEqual([]);
  });

  it('passes keystrokes and sizes to the terminal', () => {
    const { calls, say } = setup();
    say({ type: 'terminal_input', sessionId: 't', data: 'ls\r' });
    say({ type: 'terminal_resize', sessionId: 't', cols: 100, rows: 30 });
    expect(calls).toEqual(['write t ls\r', 'resize t 100x30']);
  });

  it('ignores terminal messages when there are no terminals', () => {
    const hub = new Hub(() => []);
    const client = fakeSocket();
    hub.connect(client.socket);
    client.emit('message', JSON.stringify({ type: 'terminal_input', sessionId: 't', data: 'x' }));
    client.emit('message', JSON.stringify({ type: 'terminal_resize', sessionId: 't', cols: 10, rows: 10 }));
    client.emit('message', JSON.stringify({ type: 'subscribe', sessionId: 't', afterSeq: 0 }));
    expect(client.received).toEqual([]);
  });
});

describe('Hub', () => {
  it("tells every client when the inbox, the ideas or Claude's sign-in changed", () => {
    const hub = new Hub(() => []);
    const a = fakeSocket();
    const b = fakeSocket();
    hub.connect(a.socket);
    hub.connect(b.socket);
    hub.broadcastInbox();
    hub.broadcastIdeas();
    hub.broadcastAccount();
    expect([a.received, b.received]).toEqual([
      [{ type: 'inbox' }, { type: 'ideas' }, { type: 'account' }],
      [{ type: 'inbox' }, { type: 'ideas' }, { type: 'account' }],
    ]);
  });

  it('replays history after afterSeq, then streams live events with no gap or duplicate', () => {
    const history = [event(1), event(2), event(3)];
    const hub = new Hub((_, afterSeq) => history.filter((e) => e.seq > afterSeq));
    const client = fakeSocket();
    hub.connect(client.socket);

    client.emit('message', JSON.stringify({ type: 'subscribe', sessionId: 's1', afterSeq: 1 }));
    hub.broadcastEvents([event(4)]);

    const seqs = client.received.flatMap((m) => (m.type === 'event' ? [m.event.seq] : []));
    expect(seqs).toEqual([2, 3, 4]);
  });

  it('only sends events to subscribers of that session, and stops after close', () => {
    const hub = new Hub(() => []);
    const subscribed = fakeSocket();
    const other = fakeSocket();
    hub.connect(subscribed.socket);
    hub.connect(other.socket);
    subscribed.emit('message', JSON.stringify({ type: 'subscribe', sessionId: 's1', afterSeq: 0 }));

    hub.broadcastEvents([event(1)]);
    subscribed.emit('close');
    hub.broadcastEvents([event(2)]);

    expect(subscribed.received).toHaveLength(1);
    expect(other.received).toHaveLength(0);
  });

  it('answers invalid messages with an error', () => {
    const hub = new Hub(() => []);
    const client = fakeSocket();
    hub.connect(client.socket);
    client.emit('message', 'not json');
    expect(client.received).toEqual([{ type: 'error', message: 'Invalid message' }]);
  });

  it('sends session updates to every connected client until it disconnects', () => {
    const hub = new Hub(() => []);
    const a = fakeSocket();
    const b = fakeSocket();
    hub.connect(a.socket);
    hub.connect(b.socket);
    const session = { id: 's1' } as Session;
    hub.broadcastSession(session);
    b.emit('close');
    hub.broadcastSession(session);
    expect(a.received).toEqual([
      { type: 'session', session },
      { type: 'session', session },
    ]);
    expect(b.received).toEqual([{ type: 'session', session }]);
  });

  it('stops sending events after unsubscribe', () => {
    const hub = new Hub(() => [event(1)]);
    const client = fakeSocket();
    hub.connect(client.socket);
    client.emit('message', JSON.stringify({ type: 'subscribe', sessionId: 's1', afterSeq: 0 }));
    client.emit('message', JSON.stringify({ type: 'unsubscribe', sessionId: 's1' }));
    hub.broadcastEvents([event(2)]);
    expect(client.received.map((m) => (m.type === 'event' ? m.event.seq : m.type))).toEqual([1]);
  });

  it('ignores unsubscribing from a session it never subscribed to', () => {
    const hub = new Hub(() => []);
    const client = fakeSocket();
    hub.connect(client.socket);
    client.emit('message', JSON.stringify({ type: 'unsubscribe', sessionId: 'nope' }));
    expect(client.received).toEqual([]);
  });

  it('rejects well-formed JSON that is not a client message', () => {
    const hub = new Hub(() => []);
    const client = fakeSocket();
    hub.connect(client.socket);
    client.emit('message', JSON.stringify({ type: 'subscribe', sessionId: 's1' }));
    expect(client.received).toEqual([{ type: 'error', message: 'Invalid message' }]);
  });

  it('tells every connected client when the tree changes', () => {
    const hub = new Hub(() => []);
    const a = fakeSocket();
    const b = fakeSocket();
    hub.connect(a.socket);
    hub.connect(b.socket);
    b.emit('close');
    hub.broadcastTree();
    expect(a.received).toEqual([{ type: 'tree' }]);
    expect(b.received).toEqual([]);
  });

  it('sends drafts only to clients subscribed to that session', () => {
    const hub = new Hub(() => []);
    const subscribed = fakeSocket();
    const other = fakeSocket();
    hub.connect(subscribed.socket);
    hub.connect(other.socket);
    subscribed.emit('message', JSON.stringify({ type: 'subscribe', sessionId: 's1', afterSeq: 0 }));
    hub.broadcastDraft('s1', 'Hel');
    hub.broadcastDraft('s2', 'nope');
    expect(subscribed.received).toEqual([{ type: 'draft', sessionId: 's1', text: 'Hel' }]);
    expect(other.received).toEqual([]);
  });
});
