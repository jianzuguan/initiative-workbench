import { spawn } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Health } from '@iw/shared';
import type { Config } from './config.ts';
import type { LoginService } from './launchd.ts';
import type { Paths } from './paths.ts';

/**
 * Runs the server in the background, detached from whatever started it (a terminal, the desktop
 * window), the way Orca runs its terminal daemon: closing the window or the terminal leaves the
 * server and its sessions running, and the next window finds it again. It stops only when told to
 * (`stop`), when its process is killed, or when the machine goes down.
 */

/** What answers at this machine's server address. */
export type Probe =
  { state: 'running'; pid: number; version: string } | { state: 'refused'; status: number } | { state: 'none' };

export type Launch = {
  paths: Paths;
  config: Config;
  /** IW_SERVER_TOKEN, sent with the health check when the server needs one. */
  token?: string;
  /** The server's entry point (main.ts). */
  entry: string;
  /** The environment the server starts with. */
  env?: NodeJS.ProcessEnv;
  /** The macOS login service, when it is installed: it then runs the server instead of a detached process. */
  service?: LoginService | undefined;
  /** How long to wait for a started server to answer, or a stopped one to go. */
  timeoutMs?: number;
};

export type StartResult =
  | { kind: 'started' | 'already'; pid: number; url: string; log: string }
  | { kind: 'occupied'; url: string; status: number }
  | { kind: 'failed'; url: string; log: string; exitCode: number | null };

export type StopResult =
  | { kind: 'stopped' | 'stuck'; pid: number; url: string }
  | { kind: 'not-running'; url: string }
  | { kind: 'occupied'; url: string; status: number };

const POLL_MS = 200;

/** Where this machine's server answers: a wildcard host is reached on loopback. */
export function localUrl(config: Pick<Config, 'host' | 'port'>): string {
  const host = ['', '0.0.0.0', '::'].includes(config.host) ? '127.0.0.1' : config.host;
  return `http://${host.includes(':') ? `[${host}]` : host}:${config.port}`;
}

export function logFile(paths: Paths): string {
  return join(paths.state, 'server.log');
}

/** Asks `/api/health` who is there. Any answer but a workbench's own is `refused`. */
export async function probe(url: string, token?: string): Promise<Probe> {
  let response: Response;
  try {
    response = await fetch(`${url}/api/health`, {
      headers: token ? { authorization: `Bearer ${token}` } : {},
      signal: AbortSignal.timeout(2000),
    });
  } catch {
    return { state: 'none' };
  }
  const health = Health.safeParse(await response.json().catch(() => null));
  if (!response.ok || !health.success) return { state: 'refused', status: response.status };
  return { state: 'running', pid: health.data.pid, version: health.data.version };
}

export async function status(launch: Launch): Promise<Probe> {
  return probe(localUrl(launch.config), launch.token);
}

/** Starts the server detached, unless one already answers. Resolves once it answers, or has failed. */
export async function start(launch: Launch): Promise<StartResult> {
  const url = localUrl(launch.config);
  let log = launch.service?.log ?? logFile(launch.paths);
  const before = await probe(url, launch.token);
  if (before.state === 'running') return { kind: 'already', pid: before.pid, url, log };
  if (before.state === 'refused') return { kind: 'occupied', url, status: before.status };

  let exited: () => number | null | undefined = () => undefined;
  if (!launch.service?.start()) {
    log = logFile(launch.paths);
    exited = spawnDetached(launch, log);
  }

  const deadline = Date.now() + (launch.timeoutMs ?? 15_000);
  while (Date.now() < deadline) {
    const now = await probe(url, launch.token);
    if (now.state === 'running') return { kind: 'started', pid: now.pid, url, log };
    if (exited() !== undefined) break;
    await sleep(POLL_MS);
  }
  return { kind: 'failed', url, log, exitCode: exited() ?? null };
}

/** Runs the server on its own; returns how to ask for its exit code (undefined while it runs). */
function spawnDetached(launch: Launch, log: string): () => number | null | undefined {
  mkdirSync(launch.paths.state, { recursive: true });
  const out = openSync(log, 'a');
  // Its own session (setsid) and no pipes back to us: nothing that ends this process ends it.
  // A lasting working folder, not the checkout's, so a moved or deleted worktree can't strand it.
  const child = spawn(process.execPath, [launch.entry], {
    detached: true,
    stdio: ['ignore', out, out],
    cwd: launch.paths.state,
    env: launch.env ?? process.env,
    windowsHide: true,
  });
  closeSync(out);
  let exitCode: number | null | undefined;
  child.on('exit', (code) => {
    exitCode = code;
  });
  child.unref();
  return () => exitCode;
}

/**
 * Stops the server that answers at this machine's address (SIGTERM: it ends its sessions' turns cleanly).
 * The macOS login service is unloaded first, so launchd can't bring the server straight back. That already
 * sends its own process SIGTERM, and a second one would cut the clean shutdown short.
 */
export async function stop(launch: Launch): Promise<StopResult> {
  const url = localUrl(launch.config);
  const now = await probe(url, launch.token);
  if (now.state === 'refused') return { kind: 'occupied', url, status: now.status };
  const service = launch.service?.loaded() ? launch.service : undefined;
  const servicePid = service?.pid();
  service?.unload();
  if (now.state === 'none') return { kind: 'not-running', url };
  if (now.pid !== servicePid) process.kill(now.pid, 'SIGTERM');
  // launchd kills a job that ignores SIGTERM after 20 seconds, so give it that long.
  const deadline = Date.now() + (launch.timeoutMs ?? (service ? 25_000 : 15_000));
  while (Date.now() < deadline) {
    if (!alive(now.pid) && !service?.loaded()) return { kind: 'stopped', pid: now.pid, url };
    await sleep(POLL_MS);
  }
  return { kind: 'stuck', pid: now.pid, url };
}

/**
 * Writes `entry` (the window's `start` command, and for a Windows window its `server`) to
 * `<configDir>/desktop.json`, keeping the file's other keys. Does nothing when the file already names a
 * start command or a server, so a window someone pointed elsewhere stays that way, or is unreadable.
 */
export function rememberStartCommand(configDir: string, entry: { start: string[]; server?: string }): boolean {
  const file = join(configDir, 'desktop.json');
  let desktop: Record<string, unknown> = {};
  try {
    desktop = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return false;
  }
  if (desktop.start !== undefined || desktop.server !== undefined) return false;
  mkdirSync(configDir, { recursive: true });
  writeFileSync(file, `${JSON.stringify({ ...desktop, ...entry }, null, 2)}\n`);
  return true;
}

/** The WSL distro this process runs in (`WSL_DISTRO_NAME`, which WSL sets), or undefined outside WSL. */
export function wslDistro(env: NodeJS.ProcessEnv): string | undefined {
  return env.WSL_DISTRO_NAME || undefined;
}

/**
 * What the Windows desktop window needs to start this server inside WSL2: `wsl.exe` runs the start
 * command in the distro, with the PATH (and any `XDG_*` folders) of the shell that ran
 * `pnpm workbench start`, since `wsl.exe --exec` starts with a bare environment. WSL stops a distro soon
 * after its last Windows-side process ends, which would stop the server, so once the server is up the
 * same `wsl.exe` stays as a keep-alive (`sleep infinity`). `flock` lets only one keep-alive run, however
 * often the window starts the server. The window opens the server at 127.0.0.1, which WSL2 forwards.
 */
export function windowsDesktopEntry(input: {
  distro: string;
  node: string;
  cli: string;
  port: number;
  env: NodeJS.ProcessEnv;
}): { server: string; start: string[] } {
  const keep = Object.entries(input.env)
    .filter(([name, value]) => (name === 'PATH' || name.startsWith('XDG_')) && value)
    .map(([name, value]) => `${name}=${value}`);
  const script = '"$0" "$1" start && exec flock -n "$2" sleep infinity';
  const lock = '/tmp/initiative-workbench-wsl-keepalive.lock';
  return {
    server: `http://127.0.0.1:${input.port}`,
    start: [
      'wsl.exe',
      '-d',
      input.distro,
      '--cd',
      '~',
      '--exec',
      '/usr/bin/env',
      ...keep,
      'sh',
      '-c',
      script,
      input.node,
      input.cli,
      lock,
    ],
  };
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
