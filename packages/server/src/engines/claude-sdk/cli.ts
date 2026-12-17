import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';

/** A running `claude` command: its output (stdout and stderr together), its input, and how it ended. */
export type ClaudeProcess = {
  onOutput(listener: (text: string) => void): void;
  /** `code` is null when the command could not start or was killed; `error` says why it could not start. */
  onExit(listener: (code: number | null, error?: Error) => void): void;
  write(text: string): void;
  kill(): void;
};

export type RunClaude = (args: string[]) => ClaudeProcess;

/**
 * The Claude Code binary the Agent SDK itself runs: the SDK installs it as a per-platform package
 * beside it, so the workbench needs no separate Claude Code install. Falls back to `claude` on PATH.
 */
export function claudeBinary(platform = process.platform, arch = process.arch): string {
  const fromSdk = createRequire(createRequire(import.meta.url).resolve('@anthropic-ai/claude-agent-sdk'));
  const exe = platform === 'win32' ? '.exe' : '';
  const base = `@anthropic-ai/claude-agent-sdk-${platform}-${arch}`;
  // Linux has a glibc build and a musl build; whichever is installed is the one for this machine.
  const packages = platform === 'linux' ? [base, `${base}-musl`] : [base];
  for (const name of packages) {
    try {
      const path = fromSdk.resolve(`${name}/claude${exe}`);
      if (existsSync(path)) return path;
    } catch {
      // Not installed for this platform; try the next.
    }
  }
  return 'claude';
}

/** Runs `claude <args>` with `env`, stdin kept open so a sign-in can be given its code. */
export function spawnClaude(env: NodeJS.ProcessEnv, binary: () => string = claudeBinary): RunClaude {
  return (args) => {
    const child = spawn(binary(), args, { env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    const exits: ((code: number | null, error?: Error) => void)[] = [];
    let ended = false;
    const end = (code: number | null, error?: Error) => {
      if (ended) return;
      ended = true;
      for (const listener of exits) listener(code, error);
    };
    child.on('error', (error) => end(null, error));
    child.on('close', (code) => end(code));
    // A write after the command has gone must not crash the server.
    child.stdin.on('error', () => {});
    return {
      onOutput(listener) {
        child.stdout.setEncoding('utf8').on('data', listener);
        child.stderr.setEncoding('utf8').on('data', listener);
      },
      onExit(listener) {
        exits.push(listener);
      },
      write(text) {
        child.stdin.write(text);
      },
      kill() {
        child.kill();
      },
    };
  };
}
