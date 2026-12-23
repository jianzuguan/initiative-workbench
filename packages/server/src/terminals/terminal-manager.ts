import type { Session } from '@iw/shared';
import type { CliCommand } from '../engines/types.ts';

/** The parts of a pseudo-terminal the manager uses, so tests can pass a fake. */
export type Pty = {
  onData(listener: (data: string) => void): void;
  onExit(listener: (exit: { exitCode: number }) => void): void;
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(): void;
};
/** Without `command`: the user's shell. With it: that program (a chat's terminal view). */
export type SpawnPty = (options: { cwd: string; cols: number; rows: number; command?: CliCommand }) => Pty;

/** The engine's own command line for a chat in its terminal view (`EngineAdapter.cli`). */
export type CliFor = (session: Session) => Promise<CliCommand>;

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
  /** A chat's terminal view: the engine's command line runs instead of a shell. */
  cli: boolean;
  /** While the command line is being looked up: keystrokes typed meanwhile, sent once it starts. */
  starting?: { typed: string };
};

/** How much recent output each terminal keeps, to redraw the screen when a client attaches. */
export const HISTORY_CHARS = 256 * 1024;

/**
 * Runs one shell per terminal session, and the engine's own command line for each chat in its
 * terminal view, started when a client first attaches. Output is kept only in memory (recent
 * history for redraws), never in the database. When the program exits, the next keystroke starts
 * it again in the same folder.
 */
export class TerminalManager {
  private readonly terminals = new Map<string, Terminal>();
  private readonly spawn: SpawnPty;
  private readonly getSession: (id: string) => Session | undefined;
  private readonly listener: TerminalListener;
  private readonly cliFor: CliFor | undefined;

  constructor(
    spawn: SpawnPty,
    getSession: (id: string) => Session | undefined,
    listener: TerminalListener,
    cliFor?: CliFor,
  ) {
    this.spawn = spawn;
    this.getSession = getSession;
    this.listener = listener;
    this.cliFor = cliFor;
  }

  /**
   * Starts the session's shell if needed and returns its recent output, or undefined when the
   * session is not a live terminal.
   */
  attach(sessionId: string): string | undefined {
    const terminal = this.live(sessionId);
    if (!terminal) return undefined;
    if (!terminal.pty && !terminal.starting) this.start(sessionId, terminal);
    return terminal.history;
  }

  write(sessionId: string, data: string): void {
    const terminal = this.live(sessionId);
    if (!terminal) return;
    if (!terminal.pty && !terminal.starting) this.start(sessionId, terminal);
    if (terminal.starting) terminal.starting.typed += data;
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

  /** Ends a terminal's program and forgets its output (stop, archive, back to the chat view). */
  kill(sessionId: string): void {
    const terminal = this.terminals.get(sessionId);
    this.terminals.delete(sessionId);
    if (terminal) terminal.starting = undefined;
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

  /**
   * The terminal for a terminal session, or for a chat in its terminal view, created on first use.
   * Undefined for anything else, and once archived.
   */
  private live(sessionId: string): Terminal | undefined {
    const session = this.getSession(sessionId);
    if (!session || session.archivedAt) return undefined;
    const cli = session.kind !== 'terminal';
    if (cli && (session.view !== 'terminal' || !this.cliFor)) return undefined;
    let terminal = this.terminals.get(sessionId);
    if (!terminal) {
      terminal = { pty: undefined, history: '', cols: 80, rows: 24, cwd: session.cwd, cli };
      this.terminals.set(sessionId, terminal);
    }
    return terminal;
  }

  private start(sessionId: string, terminal: Terminal): void {
    // Read afresh: the conversation id may have changed since the terminal was made.
    const session = terminal.cli ? this.getSession(sessionId) : undefined;
    if (!session || !this.cliFor) {
      this.run(sessionId, terminal, undefined);
      return;
    }
    // The command depends on whether the conversation exists yet, which takes a read to find out.
    const starting = { typed: '' };
    terminal.starting = starting;
    this.cliFor(session).then(
      (command) => {
        if (terminal.starting !== starting) return; // killed meanwhile
        terminal.starting = undefined;
        this.run(sessionId, terminal, command);
        if (starting.typed) terminal.pty?.write(starting.typed);
      },
      (error: unknown) => {
        if (terminal.starting !== starting) return;
        terminal.starting = undefined;
        this.output(sessionId, terminal, `\r\n[Could not start Claude Code: ${(error as Error).message}]\r\n`);
      },
    );
  }

  private run(sessionId: string, terminal: Terminal, command: CliCommand | undefined): void {
    const name = command?.name ?? 'a shell';
    let pty: Pty;
    try {
      pty = this.spawn({
        cwd: terminal.cwd,
        cols: terminal.cols,
        rows: terminal.rows,
        ...(command ? { command } : {}),
      });
    } catch (error) {
      // A missing folder or shell must not take the server down: say so on the screen instead.
      this.output(sessionId, terminal, `\r\n[Could not start ${name}: ${(error as Error).message}]\r\n`);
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
      const what = command
        ? `${command.name} exited with code ${exitCode}. Type to start it again.`
        : `Shell exited with code ${exitCode}. Type to start a new one.`;
      this.output(sessionId, terminal, `\r\n[${what}]\r\n`);
    });
  }

  private output(sessionId: string, terminal: Terminal, data: string): void {
    terminal.history = (terminal.history + data).slice(-HISTORY_CHARS);
    this.listener.onOutput(sessionId, data);
  }
}
