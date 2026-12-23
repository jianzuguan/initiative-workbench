import type { Session } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { HISTORY_CHARS, type Pty, TerminalManager } from '../src/terminals/terminal-manager.ts';

/** A pseudo-terminal stand-in: records what it was asked to do and lets the test produce output or exit. */
function fakePty() {
  let data: (text: string) => void = () => {};
  let exit: (e: { exitCode: number }) => void = () => {};
  const calls: string[] = [];
  const pty: Pty = {
    onData: (listener) => {
      data = listener;
    },
    onExit: (listener) => {
      exit = listener;
    },
    write: (text) => calls.push(`write ${text}`),
    resize: (cols, rows) => calls.push(`resize ${cols}x${rows}`),
    kill: () => calls.push('kill'),
  };
  return { pty, calls, print: (text: string) => data(text), exit: (exitCode: number) => exit({ exitCode }) };
}

function setup(sessions: Partial<Session>[] = [{ id: 't', kind: 'terminal', cwd: '/proj', archivedAt: null }]) {
  const ptys: ReturnType<typeof fakePty>[] = [];
  const spawned: unknown[] = [];
  const output: string[] = [];
  const manager = new TerminalManager(
    (options) => {
      spawned.push(options);
      const fake = fakePty();
      ptys.push(fake);
      return fake.pty;
    },
    (id) => sessions.find((s) => s.id === id) as Session | undefined,
    { onOutput: (id, data) => output.push(`${id}:${data}`) },
  );
  return { manager, ptys, spawned, output };
}

describe('TerminalManager', () => {
  it('starts a shell in the session’s folder on first attach, and only once', () => {
    const { manager, spawned } = setup();
    expect(manager.attach('t')).toBe('');
    expect(manager.attach('t')).toBe('');
    expect(spawned).toEqual([{ cwd: '/proj', cols: 80, rows: 24 }]);
  });

  it('counts the shells that are running', () => {
    const { manager, ptys } = setup([
      { id: 'a', kind: 'terminal', cwd: '/', archivedAt: null },
      { id: 'b', kind: 'terminal', cwd: '/', archivedAt: null },
      { id: 'c', kind: 'terminal', cwd: '/', archivedAt: null },
    ]);
    expect(manager.running()).toBe(0);
    manager.attach('a');
    manager.attach('b');
    manager.resize('c', 80, 24); // known, but its shell has not started
    expect(manager.running()).toBe(2);
    ptys[0]?.exit(0);
    expect(manager.running()).toBe(1);
    manager.kill('b');
    expect(manager.running()).toBe(0);
  });

  it('starts the shell at the size the screen reported before attaching', () => {
    const { manager, spawned } = setup();
    manager.resize('t', 132, 43);
    expect(spawned).toEqual([]);
    manager.attach('t');
    expect(spawned).toEqual([{ cwd: '/proj', cols: 132, rows: 43 }]);
  });

  it('ignores sessions that are not live terminals', () => {
    const { manager, spawned } = setup([
      { id: 'claude', kind: 'main', cwd: '/', archivedAt: null },
      { id: 'old', kind: 'terminal', cwd: '/', archivedAt: 'then' },
    ]);
    for (const id of ['claude', 'old', 'missing']) {
      expect(manager.attach(id)).toBeUndefined();
      manager.write(id, 'ls\r');
    }
    manager.resize('missing', 100, 30);
    manager.kill('missing');
    expect(spawned).toEqual([]);
  });

  it('passes keystrokes and sizes to the shell, and output to listeners and the history', () => {
    const { manager, ptys, output } = setup();
    manager.attach('t');
    manager.write('t', 'ls\r');
    manager.resize('t', 120, 40);
    ptys[0]?.print('a.txt\r\n');
    expect(ptys[0]?.calls).toEqual(['write ls\r', 'resize 120x40']);
    expect(output).toEqual(['t:a.txt\r\n']);
    expect(manager.attach('t')).toBe('a.txt\r\n');
  });

  it('keeps only the most recent output', () => {
    const { manager, ptys } = setup();
    manager.attach('t');
    ptys[0]?.print('x'.repeat(HISTORY_CHARS));
    ptys[0]?.print('end');
    const history = manager.attach('t') ?? '';
    expect(history).toHaveLength(HISTORY_CHARS);
    expect(history.endsWith('xend')).toBe(true);
  });

  it('says when the shell exits and starts a new one, at the last size, on the next keystroke', () => {
    const { manager, ptys, spawned, output } = setup();
    manager.attach('t');
    manager.resize('t', 100, 30);
    ptys[0]?.exit(1);
    expect(output.at(-1)).toBe('t:\r\n[Shell exited with code 1. Type to start a new one.]\r\n');
    // Late output from the old shell is dropped.
    ptys[0]?.print('ghost');
    ptys[0]?.exit(0);
    expect(output).toHaveLength(1);
    manager.write('t', 'pwd\r');
    expect(spawned.at(-1)).toEqual({ cwd: '/proj', cols: 100, rows: 30 });
    expect(ptys[1]?.calls).toEqual(['write pwd\r']);
  });

  it('shows why a shell could not start, without throwing, and tries again on the next keystroke', () => {
    let fail = true;
    const output: string[] = [];
    const manager = new TerminalManager(
      () => {
        if (fail) throw new Error('ENOENT /gone');
        return fakePty().pty;
      },
      () => ({ id: 't', kind: 'terminal', cwd: '/gone', archivedAt: null }) as Session,
      { onOutput: (_, data) => output.push(data) },
    );
    expect(manager.attach('t')).toBe('\r\n[Could not start a shell: ENOENT /gone]\r\n');
    manager.write('t', 'still failing');
    expect(output).toHaveLength(2);
    fail = false;
    manager.write('t', 'x');
    expect(output).toHaveLength(2);
  });

  it('kills a terminal whose shell has already exited', () => {
    const { manager, ptys } = setup();
    manager.attach('t');
    ptys[0]?.exit(0);
    manager.kill('t');
    expect(ptys[0]?.calls).toEqual([]);
    expect(manager.attach('t')).toBe('');
  });

  it('drops what a killed shell says on its way out', () => {
    const { manager, ptys, output } = setup();
    manager.attach('t');
    manager.kill('t');
    ptys[0]?.print('last words');
    ptys[0]?.exit(0);
    expect(output).toEqual([]);
    expect(manager.attach('t')).toBe('');
  });

  it('kills a shell and forgets its history; killAll ends every one', () => {
    const { manager, ptys } = setup([
      { id: 'a', kind: 'terminal', cwd: '/', archivedAt: null },
      { id: 'b', kind: 'terminal', cwd: '/', archivedAt: null },
    ]);
    manager.attach('a');
    ptys[0]?.print('old');
    manager.kill('a');
    expect(ptys[0]?.calls).toEqual(['kill']);
    expect(manager.attach('a')).toBe('');
    manager.attach('b');
    manager.killAll();
    expect(ptys.map((p) => p.calls.at(-1))).toEqual(['kill', 'kill', 'kill']);
  });
});

describe('TerminalManager for a chat’s terminal view', () => {
  const command = { name: 'Claude Code', file: '/bin/claude', args: ['--resume', 'c1'], env: { A: '1' } };

  function setupCli(cliFor: (session: Session) => Promise<typeof command> = async () => command) {
    const sessions: Partial<Session>[] = [
      { id: 'chat', kind: 'main', view: 'terminal', cwd: '/proj', archivedAt: null },
      { id: 'plain', kind: 'main', view: 'chat', cwd: '/proj', archivedAt: null },
    ];
    const ptys: ReturnType<typeof fakePty>[] = [];
    const spawned: unknown[] = [];
    const output: string[] = [];
    const asked: string[] = [];
    const manager = new TerminalManager(
      (options) => {
        spawned.push(options);
        const fake = fakePty();
        ptys.push(fake);
        return fake.pty;
      },
      (id) => sessions.find((s) => s.id === id) as Session | undefined,
      { onOutput: (id, data) => output.push(`${id}:${data}`) },
      (session) => {
        asked.push(`${session.id} ${session.view}`);
        return cliFor(session);
      },
    );
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
    return { manager, ptys, spawned, output, asked, sessions, settle };
  }

  it('runs the engine’s command line in the chat’s folder, sending what was typed while it was looked up', async () => {
    const { manager, ptys, spawned, settle } = setupCli();
    manager.resize('chat', 100, 30);
    expect(manager.attach('chat')).toBe('');
    // Attaching or typing again while it is being looked up starts nothing more.
    expect(manager.attach('chat')).toBe('');
    manager.write('chat', 'hi');
    manager.write('chat', '\r');
    expect(spawned).toEqual([]);
    await settle();
    expect(spawned).toEqual([{ cwd: '/proj', cols: 100, rows: 30, command }]);
    expect(ptys[0]?.calls).toEqual(['write hi\r']);
    manager.write('chat', 'x');
    expect(ptys[0]?.calls.at(-1)).toBe('write x');
  });

  it('starts nothing for a chat in its chat view, or with no way to find the command', () => {
    const { manager, spawned, asked } = setupCli();
    expect(manager.attach('plain')).toBeUndefined();
    const without = new TerminalManager(
      () => fakePty().pty,
      () => ({ id: 'chat', kind: 'main', view: 'terminal', cwd: '/', archivedAt: null }) as Session,
      { onOutput: () => {} },
    );
    expect(without.attach('chat')).toBeUndefined();
    expect(spawned).toEqual([]);
    expect(asked).toEqual([]);
  });

  it('reads the session afresh when it starts the command line, also after an exit', async () => {
    const { manager, ptys, output, asked, sessions, settle } = setupCli();
    manager.attach('chat');
    await settle();
    // Nothing was typed while it was looked up, so nothing is sent.
    expect(ptys[0]?.calls).toEqual([]);
    ptys[0]?.exit(3);
    expect(output.at(-1)).toBe('chat:\r\n[Claude Code exited with code 3. Type to start it again.]\r\n');
    const chat = sessions[0] as Session;
    chat.engineSessionId = 'c1';
    manager.write('chat', 'again');
    await settle();
    expect(asked).toEqual(['chat terminal', 'chat terminal']);
    expect(ptys[1]?.calls).toEqual(['write again']);
  });

  it('starts nothing if the chat view comes back while the command is being looked up', async () => {
    const { manager, spawned, settle } = setupCli();
    manager.attach('chat');
    manager.write('chat', 'lost');
    manager.kill('chat');
    await settle();
    expect(spawned).toEqual([]);
  });

  it('says why the command line could not be found or started, and tries again on the next keystroke', async () => {
    let fail = true;
    const { manager, output, spawned, settle } = setupCli(async () => {
      if (fail) throw new Error('no transcripts');
      return command;
    });
    manager.attach('chat');
    await settle();
    expect(output).toEqual(['chat:\r\n[Could not start Claude Code: no transcripts]\r\n']);
    fail = false;
    manager.write('chat', 'x');
    await settle();
    expect(spawned).toHaveLength(1);
  });

  it('drops a late failure of a command line it no longer wants', async () => {
    let reject: (error: Error) => void = () => {};
    const { manager, output, settle } = setupCli(
      () =>
        new Promise((_, no) => {
          reject = no;
        }),
    );
    manager.attach('chat');
    manager.kill('chat');
    reject(new Error('late'));
    await settle();
    expect(output).toEqual([]);
  });

  it('names the command line when it cannot be spawned', async () => {
    const output: string[] = [];
    const manager = new TerminalManager(
      () => {
        throw new Error('ENOENT /bin/claude');
      },
      () => ({ id: 'chat', kind: 'main', view: 'terminal', cwd: '/', archivedAt: null }) as Session,
      { onOutput: (_, data) => output.push(data) },
      async () => command,
    );
    manager.attach('chat');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(output).toEqual(['\r\n[Could not start Claude Code: ENOENT /bin/claude]\r\n']);
  });
});
