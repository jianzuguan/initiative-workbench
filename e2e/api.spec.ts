// The server's HTTP and WebSocket contract, without a browser: the guard, streaming, replay and restarts.
import type { ServerMessage, Session, StoredEvent } from '@iw/shared';
import WebSocket from 'ws';
import { createSession, expect, makeHome, startServer, stopServer, test } from './fixtures.ts';

/** Subscribes to a session and resolves with its events once `done` returns true. */
function collect(url: string, sessionId: string, afterSeq: number, done: (events: StoredEvent[]) => boolean) {
  const socket = new WebSocket(`${url.replace('http', 'ws')}/ws`);
  const events: StoredEvent[] = [];
  const finished = new Promise<StoredEvent[]>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out; got ${events.length} events`)), 10_000);
    socket.on('message', (data) => {
      const message = JSON.parse(String(data)) as ServerMessage;
      if (message.type === 'event') events.push(message.event);
      if (done(events)) {
        clearTimeout(timer);
        socket.close();
        resolve(events);
      }
    });
  });
  const opened = new Promise<void>((resolve) => {
    socket.on('open', () => {
      socket.send(JSON.stringify({ type: 'subscribe', sessionId, afterSeq }));
      resolve();
    });
  });
  return { opened, finished };
}

const turnDone = (events: StoredEvent[]) =>
  events.some((e) => e.body.type === 'final') && events.at(-1)?.body.type === 'status';

/** Sends one message and waits for its whole turn; returns the session's events. */
async function runTurn(url: string, sessionId: string, text: string) {
  const live = collect(url, sessionId, 0, turnDone);
  await live.opened;
  const sent = await fetch(`${url}/api/sessions/${sessionId}/messages`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text }),
  });
  expect(sent.ok).toBe(true);
  return live.finished;
}

test('health names the engine', async ({ request }) => {
  const health = await request.get('/api/health');
  expect(await health.json()).toMatchObject({ ok: true, engine: 'fake' });
});

test('refuses requests a web page could forge', async ({ server }) => {
  const forged = await fetch(`${server.url}/api/sessions`, {
    method: 'POST',
    headers: { 'content-type': 'text/plain' },
    body: '{"title":"x","kind":"terminal"}',
  });
  expect(forged.status).toBe(403);
  const crossSite = await fetch(`${server.url}/api/sessions`, { headers: { origin: 'https://evil.example' } });
  expect(crossSite.status).toBe(403);
  const socket = new WebSocket(`${server.url.replace('http', 'ws')}/ws`, {
    headers: { origin: 'https://evil.example' },
  });
  const outcome = await new Promise<string>((resolve) => {
    socket.on('error', () => resolve('refused'));
    socket.on('open', () => resolve('accepted'));
  });
  expect(outcome, 'a cross-site WebSocket').toBe('refused');
});

test('a turn streams in order, and a reconnect replays only the rest', async ({ server }) => {
  const sessionId = await createSession(server.url, 'api');
  const events = await runTurn(server.url, sessionId, 'hello');
  expect(events.map((e) => e.seq)).toEqual(events.map((_, i) => i + 1));
  expect(events.some((e) => e.body.type === 'text' && e.body.text === 'You said: hello')).toBe(true);

  const replay = collect(server.url, sessionId, 3, (rest) => rest.length >= events.length - 3);
  const rest = await replay.finished;
  expect(rest.map((e) => e.seq)).toEqual(Array.from({ length: events.length - 3 }, (_, i) => i + 4));
});

test('sessions and events survive a server restart', async ({ server }) => {
  const sessionId = await createSession(server.url, 'api');
  const events = await runTurn(server.url, sessionId, 'hello');
  await server.restart();
  const session = (await (await fetch(`${server.url}/api/sessions/${sessionId}`)).json()) as Session;
  expect(session.status).toBe('ready_for_review');
  // Shutdown adds a 'stopped' status event after the turn; the turn itself must be intact.
  const stored = (await (await fetch(`${server.url}/api/sessions/${sessionId}/events`)).json()) as StoredEvent[];
  expect(stored.length).toBeGreaterThanOrEqual(events.length);
});

test('refuses to start when ANTHROPIC_API_KEY is set in oauth mode', async () => {
  const refused = startServer(makeHome().home, { ANTHROPIC_API_KEY: 'sk-e2e' });
  await expect(refused.url).rejects.toThrow(/Refusing to start: ANTHROPIC_API_KEY/);
  await stopServer(refused.child);
});
