import type { Session } from '@iw/shared';

/** The parts of a pseudo-terminal the manager uses, so tests can pass a fake. */
export type Pty = {
  onData(listener: (data: string) => void): void;
  onExit(listener: (exit: { exitCode: number }) => void): void;
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(): void;
};
export type SpawnPty = (options: { nodeId: string; cwd: string; cols: number; rows: number }) => Pty;

/**
 * What to type first in a node's new shell, if anything: the engine's command line on the conversation the node has,
 * so a chat turned into a terminal carries on there, and so does Claude Code after the server restarts.
 */
export type OpeningLine = (session: Session) => Promise<string | undefined>;

export type TerminalListener = {
  /** New output from a terminal's shell. */
  onOutput(sessionId: string, data: string): void;
};

type Terminal = {
  pty: Pty | undefined;
  history: string;
  cols: number;
  rows: number;
  cwd: string;
  /** Until the opening line is typed: keystrokes sent meanwhile, typed after it. */
  opening?: { typed: string } | undefined;
  /** Called at the shell's first output, while there is an opening line to type. */
  onPrompt?: (() => void) | undefined;
};

/** How much recent output each terminal keeps, to redraw the screen when a client attaches. */
export const HISTORY_CHARS = 256 * 1024;

/**
 * Runs one shell per terminal, started when a client first attaches. Output is kept only in memory (recent history for
 * redraws), never in the database. When the shell exits, the next keystroke starts a new one in the same folder.
 */
export class TerminalManager {
  private readonly terminals = new Map<string, Terminal>();
  private readonly spawn: SpawnPty;
  private readonly getSession: (id: string) => Session | undefined;
  private readonly listener: TerminalListener;
  private readonly openingLine: OpeningLine | undefined;

  constructor(
    spawn: SpawnPty,
    getSession: (id: string) => Session | undefined,
    listener: TerminalListener,
    openingLine?: OpeningLine,
  ) {
    this.spawn = spawn;
    this.getSession = getSession;
    this.listener = listener;
    this.openingLine = openingLine;
  }

  /**
   * Starts the session's shell if needed and returns its recent output, or undefined when the
   * session is not a live terminal.
   */
  attach(sessionId: string): string | undefined {
    const terminal = this.live(sessionId);
    if (!terminal) return undefined;
    if (!terminal.pty) this.run(sessionId, terminal);
    return terminal.history;
  }

  write(sessionId: string, data: string): void {
    const terminal = this.live(sessionId);
    if (!terminal) return;
    if (!terminal.pty) this.run(sessionId, terminal);
    if (terminal.opening) terminal.opening.typed += data;
    else terminal.pty?.write(data);
  }

  /** Also before the shell starts, so it starts at the screen's size (clients send it first). */
  resize(sessionId: string, cols: number, rows: number): void {
    const terminal = this.live(sessionId);
    if (!terminal) return;
    terminal.cols = cols;
    terminal.rows = rows;
    terminal.pty?.resize(cols, rows);
  }

  /** Ends a terminal's program and forgets its output (stop, archive, turned into a chat). */
  kill(sessionId: string): void {
    const terminal = this.terminals.get(sessionId);
    this.terminals.delete(sessionId);
    if (terminal) terminal.opening = undefined;
    const pty = terminal?.pty;
    if (!terminal || !pty) return;
    // Detach first, so the dying shell's last output and exit don't reach anyone.
    terminal.pty = undefined;
    pty.kill();
  }

  /** How many programs are running, shells and chats' terminal views alike. */
  running(): number {
    return [...this.terminals.values()].filter((t) => t.pty).length;
  }

  killAll(): void {
    for (const id of [...this.terminals.keys()]) this.kill(id);
  }

  /** The node's terminal, created on first use. Undefined for a chat or an unknown node, and once archived. */
  private live(sessionId: string): Terminal | undefined {
    const session = this.getSession(sessionId);
    if (!session || session.archivedAt || session.view !== 'terminal') return undefined;
    let terminal = this.terminals.get(sessionId);
    if (!terminal) {
      terminal = { pty: undefined, history: '', cols: 80, rows: 24, cwd: session.cwd };
      this.terminals.set(sessionId, terminal);
      this.prepareOpening(terminal, session);
    }
    return terminal;
  }

  /** Types the opening line once it is known and the shell has shown its prompt (its first output). */
  private prepareOpening(terminal: Terminal, session: Session): void {
    if (!this.openingLine || !session.hasConversation) return;
    const opening = { typed: '' };
    terminal.opening = opening;
    const line = this.openingLine(session).catch((error: unknown) => {
      this.output(session.id, terminal, `\r\n[Could not open Claude Code: ${(error as Error).message}]\r\n`);
      return undefined;
    });
    terminal.onPrompt = () => {
      terminal.onPrompt = undefined;
      line.then((text) => {
        if (terminal.opening !== opening) return; // killed meanwhile
        terminal.opening = undefined;
        terminal.pty?.write(`${text ? `${text}\r` : ''}${opening.typed}`);
      });
    };
  }

  private run(sessionId: string, terminal: Terminal): void {
    let pty: Pty;
    try {
      pty = this.spawn({ nodeId: sessionId, cwd: terminal.cwd, cols: terminal.cols, rows: terminal.rows });
    } catch (error) {
      // A missing folder or shell must not take the server down: say so on the screen instead.
      this.output(sessionId, terminal, `\r\n[Could not start a shell: ${(error as Error).message}]\r\n`);
      return;
    }
    terminal.pty = pty;
    pty.onData((data) => {
      if (terminal.pty !== pty) return;
      this.output(sessionId, terminal, data);
      terminal.onPrompt?.();
    });
    pty.onExit(({ exitCode }) => {
      if (terminal.pty !== pty) return;
      terminal.pty = undefined;
      const text = `Shell exited with code ${exitCode}. Type to start a new one.`;
      this.output(sessionId, terminal, `\r\n[${text}]\r\n`);
    });
  }

  private output(sessionId: string, terminal: Terminal, data: string): void {
    terminal.history = (terminal.history + data).slice(-HISTORY_CHARS);
    this.listener.onOutput(sessionId, data);
  }
}
