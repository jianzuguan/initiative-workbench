import { appendFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Session, StoredEvent } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { openDb } from '../src/db/open.ts';
import { createFakeEngine } from '../src/engines/fake.ts';
import { transcriptFile } from '../src/engines/fake-cli.ts';
import { listEvents } from '../src/store/events.ts';
import { createSession, getSession, getTerminalMark, updateSession } from '../src/store/sessions.ts';
import { engineConversation, SessionBusy, SupervisorRegistry } from '../src/supervisor/session-supervisor.ts';

/** A chat on the fake engine, whose command line saves its conversations in a temp folder. */
function setup(values: Partial<Session> = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'iw-terminal-view-'));
  mkdirSync(folder, { recursive: true });
  const db = openDb(':memory:');
  createSession(db, { id: 's1', engine: 'fake', title: 'one', cwd: '/work' });
  if (Object.keys(values).length) updateSession(db, 's1', values);
  const events: StoredEvent[] = [];
  const sessions: Session[] = [];
  const registry = new SupervisorRegistry(db, createFakeEngine({ transcripts: folder }), {
    onEvents: (stored) => events.push(...stored),
    onSession: (session) => sessions.push(session),
  });
  /** Saves lines as if typed into the fake command line of conversation `id`. */
  const typed = (id: string, ...lines: [string, 'user' | 'assistant', string][]) => {
    for (const [uuid, role, text] of lines) {
      appendFileSync(transcriptFile(folder, id), `${JSON.stringify({ uuid, role, text })}\n`);
    }
  };
  const supervisor = registry.get('s1');
  if (!supervisor) throw new Error('no supervisor');
  return { db, supervisor, events, sessions, typed };
}

describe('turning a chat into a terminal and back', () => {
  it('opens on a new chat: no conversation yet, so nothing is marked as already seen', async () => {
    const { db, supervisor, sessions } = setup();
    const opened = await supervisor.openTerminal();
    expect(opened).toMatchObject({ view: 'terminal', hasConversation: true });
    expect(getTerminalMark(db, 's1')).toBe('');
    expect(sessions.at(-1)?.view).toBe('terminal');
    // Opening it again changes nothing.
    expect(await supervisor.openTerminal()).toEqual(opened);
    expect(sessions).toHaveLength(1);
  });

  it('brings back what was typed in the terminal, closes those turns and keeps the conversation', async () => {
    const { db, supervisor, events, typed } = setup();
    await supervisor.openTerminal();
    typed('s1', ['u1', 'user', 'hello'], ['a1', 'assistant', 'You said: hello']);
    const closed = await supervisor.closeTerminal();
    expect(closed).toMatchObject({ view: 'chat', engineSessionId: 's1', engine: 'fake', status: 'ready_for_review' });
    expect(getTerminalMark(db, 's1')).toBeNull();
    expect(events.map((e) => e.body)).toEqual([
      { type: 'user_message', text: 'hello' },
      { type: 'text', messageId: 'a1:0', text: 'You said: hello', fromSubagent: false },
      { type: 'final', result: 'success' },
    ]);
    // Closing again adds nothing.
    await supervisor.closeTerminal();
    expect(listEvents(db, 's1', 0)).toHaveLength(3);
  });

  it('brings back only what came after the chat’s part of the conversation', async () => {
    const { supervisor, events, typed } = setup({ engineSessionId: 'conv', engine: 'fake' });
    typed('conv', ['u1', 'user', 'earlier'], ['a1', 'assistant', 'old']);
    await supervisor.openTerminal();
    typed('conv', ['u2', 'user', 'later'], ['a2', 'assistant', 'new']);
    const closed = await supervisor.closeTerminal();
    expect(closed.engineSessionId).toBe('conv');
    expect(events.map((e) => e.body.type === 'user_message' && e.body.text).filter(Boolean)).toEqual(['later']);
  });

  it('leaves a chat that nothing was typed into as it was', async () => {
    const { supervisor, events } = setup();
    await supervisor.openTerminal();
    const closed = await supervisor.closeTerminal();
    expect(closed).toMatchObject({ view: 'chat', engineSessionId: null, status: 'idle' });
    expect(events).toEqual([]);
  });

  it('refuses to open while a turn is running', async () => {
    const busy = setup({ status: 'working' });
    await expect(busy.supervisor.openTerminal()).rejects.toBeInstanceOf(SessionBusy);
  });

  it('refuses to send from the chat while the terminal has the conversation', async () => {
    const { supervisor, db } = setup();
    await supervisor.openTerminal();
    await expect(supervisor.send('hi')).rejects.toThrow('Turn the terminal into a chat');
    expect(listEvents(db, 's1', 0)).toEqual([]);
  });

  it('closes the chat’s engine process before the terminal takes over, and resumes it after', async () => {
    const { supervisor, db } = setup();
    await supervisor.send('first');
    await new Promise((resolve) => setTimeout(resolve, 20));
    const before = getSession(db, 's1');
    expect(before?.engineSessionId).toBe('fake-s1');
    await supervisor.openTerminal();
    expect(listEvents(db, 's1', 0).at(-1)?.body).toEqual({ type: 'status', status: 'stopped' });
    await supervisor.closeTerminal();
    await supervisor.send('second');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(getSession(db, 's1')?.engineSessionId).toBe('fake-s1');
  });
});

describe('Claude Code run in a terminal', () => {
  const terminal = { view: 'terminal', engine: 'shell', cwd: '/home' } as const;

  it('gives the terminal its session id and folder, so it can become a chat with all of it', async () => {
    const { db, supervisor, sessions, events, typed } = setup(terminal);
    expect(getSession(db, 's1')?.hasConversation).toBe(false);
    supervisor.followTerminal({ id: 'conv', cwd: '/home/app' });
    expect(sessions.at(-1)).toMatchObject({
      view: 'terminal',
      engineSessionId: 'conv',
      engine: 'fake',
      cwd: '/home/app',
      hasConversation: true,
    });
    // Every prompt reports it again.
    supervisor.followTerminal({ id: 'conv', cwd: '/home/app' });
    expect(sessions).toHaveLength(1);
    typed('conv', ['u1', 'user', 'hello'], ['a1', 'assistant', 'hi']);
    expect(await supervisor.closeTerminal()).toMatchObject({ view: 'chat', engineSessionId: 'conv' });
    expect(events.map((e) => e.body.type)).toEqual(['user_message', 'text', 'final']);
  });

  it('follows it to another conversation, all of which is new to the chat', async () => {
    const { db, supervisor, events, typed } = setup({ engineSessionId: 'one', engine: 'fake' });
    typed('one', ['u1', 'user', 'earlier']);
    await supervisor.openTerminal();
    supervisor.followTerminal({ id: 'one', cwd: '/work' });
    expect(getTerminalMark(db, 's1')).toBe('u1');
    supervisor.followTerminal({ id: 'two', cwd: '/work' });
    expect(getTerminalMark(db, 's1')).toBe('');
    typed('two', ['u2', 'user', 'after clear']);
    await supervisor.closeTerminal();
    expect(events.map((e) => e.body.type === 'user_message' && e.body.text).filter(Boolean)).toEqual(['after clear']);
  });

  it('is ignored once the node is a chat', () => {
    const { supervisor, sessions } = setup();
    supervisor.followTerminal({ id: 'late', cwd: '/x' });
    expect(sessions).toEqual([]);
  });
});

describe('engineConversation', () => {
  const session = { id: 's', cwd: '/w', engine: 'claude-sdk', engineSessionId: 'c' } as Session;
  it('is the conversation this engine already has, else a new one under the session’s id', () => {
    expect(engineConversation(session, 'claude-sdk')).toEqual({ id: 'c', cwd: '/w' });
    expect(engineConversation(session, 'fake')).toEqual({ id: 's', cwd: '/w' });
    expect(engineConversation({ ...session, engineSessionId: null }, 'claude-sdk')).toEqual({ id: 's', cwd: '/w' });
  });
});
