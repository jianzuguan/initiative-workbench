import type { Session } from '@iw/shared';

/** The parts of a pseudo-terminal the manager uses, so tests can pass a fake. */
export type Pty = {
  onData(listener: (data: string) => void): void;
  onExit(listener: (exit: { exitCode: number }) => void): void;
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(): void;
};
export type SpawnPty = (options: { cwd: string; cols: number; rows: number }) => Pty;

export type TerminalListener = {
  /** New output from a terminal's shell. */
  onOutput(sessionId: string, data: string): void;
};

type Terminal = { pty: Pty | undefined; history: string; cols: number; rows: number; cwd: string };

/** How much recent output each terminal keeps, to redraw the screen when a client attaches. */
export const HISTORY_CHARS = 256 * 1024;

/**
 * Runs one shell per terminal session, started when a client first attaches. Output is kept only
 * in memory (recent history for redraws), never in the database. When the shell exits, the next
 * keystroke starts a new one in the same folder.
 */
export class TerminalManager {
  private readonly terminals = new Map<string, Terminal>();
  private readonly spawn: SpawnPty;
  private readonly getSession: (id: string) => Session | undefined;
  private readonly listener: TerminalListener;

  constructor(spawn: SpawnPty, getSession: (id: string) => Session | undefined, listener: TerminalListener) {
    this.spawn = spawn;
    this.getSession = getSession;
    this.listener = listener;
  }

  /**
   * Starts the session's shell if needed and returns its recent output, or undefined when the
   * session is not a live terminal.
   */
  attach(sessionId: string): string | undefined {
    const terminal = this.live(sessionId);
    if (!terminal) return undefined;
    if (!terminal.pty) this.start(sessionId, terminal);
    return terminal.history;
  }

  write(sessionId: string, data: string): void {
    const terminal = this.live(sessionId);
    if (!terminal) return;
    if (!terminal.pty) this.start(sessionId, terminal);
    terminal.pty?.write(data);
  }

  /** Also before the shell starts, so it starts at the screen's size (clients send it first). */
  resize(sessionId: string, cols: number, rows: number): void {
    const terminal = this.live(sessionId);
    if (!terminal) return;
    terminal.cols = cols;
    terminal.rows = rows;
    terminal.pty?.resize(cols, rows);
  }

  /** Ends a terminal's shell and forgets its output (stop, archive). */
  kill(sessionId: string): void {
    const terminal = this.terminals.get(sessionId);
    this.terminals.delete(sessionId);
    const pty = terminal?.pty;
    if (!terminal || !pty) return;
    // Detach first, so the dying shell's last output and exit don't reach anyone.
    terminal.pty = undefined;
    pty.kill();
  }

  killAll(): void {
    for (const id of [...this.terminals.keys()]) this.kill(id);
  }

  /** The terminal for a session that is a terminal and not archived, created on first use. */
  private live(sessionId: string): Terminal | undefined {
    const session = this.getSession(sessionId);
    if (session?.kind !== 'terminal' || session.archivedAt) return undefined;
    let terminal = this.terminals.get(sessionId);
    if (!terminal) {
      terminal = { pty: undefined, history: '', cols: 80, rows: 24, cwd: session.cwd };
      this.terminals.set(sessionId, terminal);
    }
    return terminal;
  }

  private start(sessionId: string, terminal: Terminal): void {
    let pty: Pty;
    try {
      pty = this.spawn({ cwd: terminal.cwd, cols: terminal.cols, rows: terminal.rows });
    } catch (error) {
      // A missing folder or shell must not take the server down: say so on the screen instead.
      this.output(sessionId, terminal, `\r\n[Could not start a shell: ${(error as Error).message}]\r\n`);
      return;
    }
    terminal.pty = pty;
    pty.onData((data) => {
      if (terminal.pty !== pty) return;
      this.output(sessionId, terminal, data);
    });
    pty.onExit(({ exitCode }) => {
      if (terminal.pty !== pty) return;
      terminal.pty = undefined;
      this.output(sessionId, terminal, `\r\n[Shell exited with code ${exitCode}. Type to start a new one.]\r\n`);
    });
  }

  private output(sessionId: string, terminal: Terminal, data: string): void {
    terminal.history = (terminal.history + data).slice(-HISTORY_CHARS);
    this.listener.onOutput(sessionId, data);
  }
}
