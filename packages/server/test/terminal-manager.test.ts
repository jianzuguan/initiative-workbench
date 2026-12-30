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

function setup(sessions: Partial<Session>[] = [{ id: 't', view: 'terminal', cwd: '/proj', archivedAt: null }]) {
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
    expect(spawned).toEqual([{ nodeId: 't', cwd: '/proj', cols: 80, rows: 24 }]);
  });

  it('counts the shells that are running', () => {
    const { manager, ptys } = setup([
      { id: 'a', view: 'terminal', cwd: '/', archivedAt: null },
      { id: 'b', view: 'terminal', cwd: '/', archivedAt: null },
      { id: 'c', view: 'terminal', cwd: '/', archivedAt: null },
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
    expect(spawned).toEqual([{ nodeId: 't', cwd: '/proj', cols: 132, rows: 43 }]);
  });

  it('ignores sessions that are not live terminals', () => {
    const { manager, spawned } = setup([
      { id: 'claude', view: 'chat', cwd: '/', archivedAt: null },
      { id: 'old', view: 'terminal', cwd: '/', archivedAt: 'then' },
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
    expect(spawned.at(-1)).toEqual({ nodeId: 't', cwd: '/proj', cols: 100, rows: 30 });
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
      () => ({ id: 't', view: 'terminal', cwd: '/gone', archivedAt: null }) as Session,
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
      { id: 'a', view: 'terminal', cwd: '/', archivedAt: null },
      { id: 'b', view: 'terminal', cwd: '/', archivedAt: null },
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

describe('opening line', () => {
  function setupLine(line: () => Promise<string | undefined>) {
    const session = { id: 't', view: 'terminal', cwd: '/proj', archivedAt: null, hasConversation: true } as Session;
    const ptys: ReturnType<typeof fakePty>[] = [];
    const output: string[] = [];
    let asked = 0;
    const manager = new TerminalManager(
      () => {
        const fake = fakePty();
        ptys.push(fake);
        return fake.pty;
      },
      () => session,
      { onOutput: (_, data) => output.push(data) },
      () => {
        asked += 1;
        return line();
      },
    );
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
    return { manager, ptys, output, session, settle, asked: () => asked };
  }

  it('is typed once the shell shows its prompt, before what was typed meanwhile', async () => {
    const { manager, ptys, settle, asked } = setupLine(async () => 'claude --resume c1');
    manager.attach('t');
    manager.write('t', 'h');
    manager.write('t', 'i');
    await settle();
    expect(ptys[0]?.calls).toEqual([]);
    ptys[0]?.print('$ ');
    ptys[0]?.print('more');
    await settle();
    expect(ptys[0]?.calls).toEqual(['write claude --resume c1\rhi']);
    manager.write('t', 'x');
    expect(ptys[0]?.calls.at(-1)).toBe('write x');
    // Only the first shell: after an exit the user gets a plain one.
    ptys[0]?.exit(0);
    manager.write('t', 'ls');
    ptys[1]?.print('$ ');
    await settle();
    expect(ptys[1]?.calls).toEqual(['write ls']);
    expect(asked()).toBe(1);
  });

  it('is not looked up for a terminal Claude Code was never used in', async () => {
    const { manager, ptys, session, asked } = setupLine(async () => 'claude');
    session.hasConversation = false;
    manager.attach('t');
    manager.write('t', 'ls');
    expect(ptys[0]?.calls).toEqual(['write ls']);
    expect(asked()).toBe(0);
  });

  it('leaves a plain shell when there is none, or it could not be found, saying why', async () => {
    const none = setupLine(async () => undefined);
    none.manager.attach('t');
    none.manager.write('t', 'ls');
    none.ptys[0]?.print('$ ');
    await none.settle();
    expect(none.ptys[0]?.calls).toEqual(['write ls']);

    const failing = setupLine(() => Promise.reject(new Error('no transcripts')));
    failing.manager.attach('t');
    failing.ptys[0]?.print('$ ');
    await failing.settle();
    expect(failing.output).toContain('\r\n[Could not open Claude Code: no transcripts]\r\n');
    failing.manager.write('t', 'ls');
    expect(failing.ptys[0]?.calls.at(-1)).toBe('write ls');
  });

  it('is dropped when the terminal is killed first', async () => {
    const { manager, ptys, settle } = setupLine(async () => 'claude');
    manager.attach('t');
    ptys[0]?.print('$ ');
    manager.kill('t');
    await settle();
    expect(ptys[0]?.calls).toEqual(['kill']);
  });
});
