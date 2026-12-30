import { type ChildProcess, execFileSync, spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as createNetServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  type Launch,
  localUrl,
  logFile,
  probe,
  rememberStartCommand,
  start,
  status,
  stop,
  windowsDesktopEntry,
  wslDistro,
} from '../src/background.ts';
import { Config } from '../src/config.ts';
import type { LoginService } from '../src/launchd.ts';
import { resolvePaths } from '../src/paths.ts';

const entry = join(import.meta.dirname, '../src/main.ts');
const cli = join(import.meta.dirname, '../src/background-cli.ts');

function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const server = createNetServer().listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => resolve(typeof address === 'object' && address ? address.port : 0));
    });
  });
}

/** A fresh XDG home with the fake engine on a free port. */
async function setup(extra: Record<string, unknown> = {}): Promise<Launch & { env: NodeJS.ProcessEnv }> {
  const home = mkdtempSync(join(tmpdir(), 'iw-background-'));
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    XDG_CONFIG_HOME: join(home, 'config'),
    XDG_DATA_HOME: join(home, 'data'),
    XDG_STATE_HOME: join(home, 'state'),
    XDG_CACHE_HOME: join(home, 'cache'),
  };
  delete env.IW_SERVER_TOKEN;
  delete env.ANTHROPIC_API_KEY;
  const paths = resolvePaths(env, home);
  const config = Config.parse({ engine: 'fake', prPollMinutes: 0, port: await freePort(), ...extra });
  mkdirSync(paths.config, { recursive: true });
  writeFileSync(join(paths.config, 'config.json'), JSON.stringify(config));
  return { paths, config, entry, env, timeoutMs: 20_000 };
}

const started: Launch[] = [];
afterEach(async () => {
  // Kill whatever still answers, without going through stop(): a broken stop() (or a mutant of it)
  // must not leave detached servers behind.
  for (const launch of started.splice(0)) {
    const health = await fetch(`http://127.0.0.1:${launch.config.port}/api/health`).then(
      (r) => r.json(),
      () => null,
    );
    if (typeof health?.pid === 'number') {
      try {
        process.kill(health.pid, 'SIGKILL');
      } catch {}
    }
  }
});

describe('localUrl', () => {
  it('reaches a wildcard host on loopback and brackets IPv6', () => {
    expect(localUrl({ host: '127.0.0.1', port: 4317 })).toBe('http://127.0.0.1:4317');
    expect(localUrl({ host: '0.0.0.0', port: 1 })).toBe('http://127.0.0.1:1');
    expect(localUrl({ host: '::', port: 1 })).toBe('http://127.0.0.1:1');
    expect(localUrl({ host: '', port: 1 })).toBe('http://127.0.0.1:1');
    expect(localUrl({ host: '::1', port: 2 })).toBe('http://[::1]:2');
    expect(localUrl({ host: 'localhost', port: 3 })).toBe('http://localhost:3');
  });
});

describe('probe', () => {
  it('tells a workbench from nothing and from something else', async () => {
    expect(await probe(`http://127.0.0.1:${await freePort()}`)).toEqual({ state: 'none' });
    const other = createServer((req, res) => {
      const auth = req.headers.authorization;
      if (auth === 'Bearer tok')
        res.end(JSON.stringify({ ok: true, version: '9', engine: 'x', authMode: 'oauth', pid: 42 }));
      else if (auth) res.writeHead(401).end('{"error":"no"}');
      else res.end('<html>not us</html>');
    });
    await new Promise<void>((resolve) => other.listen(0, '127.0.0.1', resolve));
    const address = other.address();
    const url = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
    try {
      expect(await probe(url, 'tok')).toEqual({ state: 'running', pid: 42, version: '9' });
      expect(await probe(url, 'wrong')).toEqual({ state: 'refused', status: 401 });
      expect(await probe(url)).toEqual({ state: 'refused', status: 200 });
      const occupied = await setup({ port: Number(new URL(url).port) });
      expect(await start(occupied)).toEqual({ kind: 'occupied', url, status: 200 });
      expect(await stop(occupied)).toEqual({ kind: 'occupied', url, status: 200 });
    } finally {
      other.close();
    }
  });
});

describe('the background server', () => {
  it('starts detached, outlives the process that started it, and stops when told', async () => {
    const launch = await setup();
    const url = localUrl(launch.config);
    expect(await stop(launch)).toEqual({ kind: 'not-running', url });

    // Started from a short-lived process (like a terminal that is then closed): the server stays.
    const run = spawnSync(process.execPath, [cli, 'start'], { env: launch.env, encoding: 'utf8', timeout: 30_000 });
    started.push(launch);
    expect(run.stderr).toBe('');
    expect(run.stdout).toContain(`Started at ${url}`);
    expect(run.status).toBe(0);
    const running = await status(launch);
    expect(running).toMatchObject({ state: 'running', version: expect.any(String) });
    const pid = running.state === 'running' ? running.pid : 0;
    expect(pid).not.toBe(run.pid);
    // It leads its own session, so a terminal's hangup or the window's process group can't reach it.
    expect(execFileSync('ps', ['-o', 'sid=', '-p', String(pid)], { encoding: 'utf8' }).trim()).toBe(String(pid));

    expect(await start(launch)).toEqual({ kind: 'already', pid, url, log: logFile(launch.paths) });
    expect(readFileSync(logFile(launch.paths), 'utf8')).toContain(`listening ${url}`);
    // The desktop window learns how to start it.
    expect(JSON.parse(readFileSync(join(launch.paths.config, 'desktop.json'), 'utf8'))).toEqual({
      start: [process.execPath, cli, 'start'],
    });

    expect(await stop(launch)).toEqual({ kind: 'stopped', pid, url });
    expect(() => process.kill(pid, 0)).toThrow(/ESRCH/);
    expect(await status(launch)).toEqual({ state: 'none' });
  }, 60_000);

  it('starts again in the same process, and reports a server that exits at once', async () => {
    const launch = await setup();
    const first = await start(launch);
    started.push(launch);
    expect(first).toMatchObject({ kind: 'started', url: localUrl(launch.config) });
    const pid = first.kind === 'started' ? first.pid : 0;
    expect(execFileSync('ps', ['-o', 'sid=', '-p', String(pid)], { encoding: 'utf8' }).trim()).toBe(String(pid));
    await stop(launch);

    // ANTHROPIC_API_KEY in oauth mode: the server refuses to start and says why in the log.
    const refused = await setup({ engine: 'claude-sdk' });
    const result = await start({ ...refused, env: { ...refused.env, ANTHROPIC_API_KEY: 'sk-test' } });
    expect(result).toEqual({ kind: 'failed', url: localUrl(refused.config), log: logFile(refused.paths), exitCode: 1 });
    expect(readFileSync(logFile(refused.paths), 'utf8')).toContain('Refusing to start');
  }, 60_000);
});

/**
 * A stand-in for launchd: runs the real server as its job, and like launchd starts it again whenever it
 * ends while the job is loaded.
 */
function fakeLaunchd(launch: Launch): LoginService & { calls: string[]; runs: number } {
  let child: ChildProcess | undefined;
  let loaded = false;
  const run = () => {
    service.runs += 1;
    child = spawn(process.execPath, [entry], { env: launch.env, stdio: 'ignore' });
    child.on('exit', () => {
      child = undefined;
      if (loaded) run();
    });
  };
  const service = {
    log: '/logs/launchd.log',
    calls: [] as string[],
    runs: 0,
    loaded: () => loaded || child !== undefined,
    pid: () => child?.pid,
    start: () => {
      service.calls.push('start');
      loaded = true;
      if (!child) run();
      return true;
    },
    unload: () => {
      service.calls.push('unload');
      loaded = false;
      child?.kill('SIGTERM');
    },
  };
  return service;
}

describe('with the macOS login service installed', () => {
  it('has launchd run the server, and shuts it down for good', async () => {
    const launch = await setup();
    const service = fakeLaunchd(launch);
    const mac = { ...launch, service };
    started.push(launch);
    const url = localUrl(launch.config);
    const first = await start(mac);
    expect(first).toEqual({ kind: 'started', pid: service.pid(), url, log: service.log });
    expect(await start(mac)).toMatchObject({ kind: 'already', log: service.log });

    expect(await stop(mac)).toEqual({ kind: 'stopped', pid: first.kind === 'started' ? first.pid : 0, url });
    expect(service.loaded()).toBe(false);
    expect(await status(mac)).toEqual({ state: 'none' });
    expect(await stop(mac)).toEqual({ kind: 'not-running', url });
    expect(service.calls).toEqual(['start', 'unload']);
    expect(service.runs).toBe(1);
  }, 60_000);

  it('stops a server started another way, and the service waiting to take its place', async () => {
    const launch = await setup();
    started.push(launch);
    const first = await start(launch);
    const calls: string[] = [];
    let loaded = true;
    const service: LoginService = {
      log: '/logs/launchd.log',
      loaded: () => loaded,
      pid: () => undefined,
      start: () => false,
      unload: () => {
        calls.push('unload');
        loaded = false;
      },
    };
    expect(await stop({ ...launch, service })).toMatchObject({
      kind: 'stopped',
      pid: first.kind === 'started' ? first.pid : 0,
    });
    // Loaded but not answering, such as a job that keeps failing: it is taken out too.
    loaded = true;
    expect(await stop({ ...launch, service })).toMatchObject({ kind: 'not-running' });
    expect(calls).toEqual(['unload', 'unload']);

    // launchd won't run it (no desktop login): start it detached, as without the service.
    expect(await start({ ...launch, service })).toMatchObject({ kind: 'started', log: logFile(launch.paths) });
  }, 60_000);

  it('leaves the service alone when something else answers', async () => {
    const other = createServer((_, res) => res.end('not us'));
    await new Promise<void>((resolve) => other.listen(0, '127.0.0.1', resolve));
    const address = other.address();
    const launch = await setup({ port: typeof address === 'object' && address ? address.port : 0 });
    const service = fakeLaunchd(launch);
    try {
      expect(await stop({ ...launch, service })).toMatchObject({ kind: 'occupied' });
      expect(service.calls).toEqual([]);
    } finally {
      other.close();
    }
  });
});

describe('stop', () => {
  it('reports a server that ignores the request to stop', async () => {
    const launch = await setup();
    // Answers health like a workbench, and ignores SIGTERM.
    const script = `process.on('SIGTERM', () => {});
      require('node:http').createServer((q, s) => s.end(JSON.stringify({ ok: true, version: '1', engine: 'fake', authMode: 'oauth', pid: process.pid })))
        .listen(${launch.config.port}, '127.0.0.1', () => console.log('up'));`;
    const child = spawn(process.execPath, ['-e', script], { stdio: ['ignore', 'pipe', 'inherit'] });
    await new Promise((resolve) => child.stdout.once('data', resolve));
    try {
      const url = localUrl(launch.config);
      const began = Date.now();
      expect(await stop({ ...launch, timeoutMs: 600 })).toEqual({ kind: 'stuck', pid: child.pid, url });
      expect(Date.now() - began).toBeLessThan(5000);
      expect(child.exitCode).toBeNull();
    } finally {
      child.kill('SIGKILL');
    }
  });
});

describe('rememberStartCommand', () => {
  it('writes the command once, keeps what the file says, and leaves a window pointed elsewhere', async () => {
    const { paths } = await setup();
    const file = join(paths.config, 'desktop.json');
    expect(rememberStartCommand(paths.config, { start: ['node', 'a'] })).toBe(true);
    expect(rememberStartCommand(paths.config, { start: ['node', 'b'] })).toBe(false);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ start: ['node', 'a'] });

    writeFileSync(file, '{"server": "http://laptop:4317"}');
    expect(rememberStartCommand(paths.config, { start: ['node', 'a'] })).toBe(false);
    writeFileSync(file, '{"other": 1}');
    expect(rememberStartCommand(paths.config, { start: ['node', 'a'] })).toBe(true);
    expect(readFileSync(file, 'utf8')).toBe('{\n  "other": 1,\n  "start": [\n    "node",\n    "a"\n  ]\n}\n');
    writeFileSync(file, '{ broken');
    expect(rememberStartCommand(paths.config, { start: ['node', 'a'] })).toBe(false);
    expect(readFileSync(file, 'utf8')).toBe('{ broken');

    const fresh = resolvePaths({}, mkdtempSync(join(tmpdir(), 'iw-background-')));
    expect(rememberStartCommand(fresh.config, { start: ['node'] })).toBe(true);
  });
});

describe('the Windows window and a server in WSL2', () => {
  it('writes the server and the start command together, once', async () => {
    const { paths } = await setup();
    const entry = { server: 'http://127.0.0.1:4317', start: ['wsl.exe', '-d', 'Ubuntu'] };
    expect(rememberStartCommand(paths.config, entry)).toBe(true);
    expect(JSON.parse(readFileSync(join(paths.config, 'desktop.json'), 'utf8'))).toEqual(entry);
    expect(rememberStartCommand(paths.config, { start: ['other'] })).toBe(false);
  });

  it('knows it is in WSL from WSL_DISTRO_NAME', () => {
    expect(wslDistro({ WSL_DISTRO_NAME: 'Ubuntu-24.04' })).toBe('Ubuntu-24.04');
    expect(wslDistro({ WSL_DISTRO_NAME: '' })).toBeUndefined();
    expect(wslDistro({})).toBeUndefined();
  });

  it("starts the server through wsl.exe with this shell's PATH, then keeps the distro up", () => {
    const entry = windowsDesktopEntry({
      distro: 'Ubuntu',
      node: '/home/zo/.nvm/versions/node/v24/bin/node',
      cli: '/home/zo/iw/packages/server/src/background-cli.ts',
      port: 4399,
      env: {
        PATH: '/usr/bin:/mnt/c/Program Files/x',
        XDG_DATA_HOME: '/data',
        XDG_EMPTY: '',
        HOME: '/home/zo',
        IW_SERVER_TOKEN: 'secret',
      },
    });
    expect(entry).toEqual({
      server: 'http://127.0.0.1:4399',
      start: [
        'wsl.exe',
        '-d',
        'Ubuntu',
        '--cd',
        '~',
        '--exec',
        '/usr/bin/env',
        'PATH=/usr/bin:/mnt/c/Program Files/x',
        'XDG_DATA_HOME=/data',
        'sh',
        '-c',
        '"$0" "$1" start && exec flock -n "$2" sleep infinity',
        '/home/zo/.nvm/versions/node/v24/bin/node',
        '/home/zo/iw/packages/server/src/background-cli.ts',
        '/tmp/initiative-workbench-wsl-keepalive.lock',
      ],
    });
  });

  it('runs: the script starts the server, then holds the lock so only one keep-alive stays', () => {
    const dir = mkdtempSync(join(tmpdir(), 'iw-wsl-'));
    const fake = join(dir, 'fake-cli.sh');
    writeFileSync(fake, 'echo "$1" >> "$(dirname "$0")/ran"\n');
    const { start: command } = windowsDesktopEntry({ distro: 'x', node: 'sh', cli: fake, port: 1, env: {} });
    const lock = join(dir, 'lock');
    const script = command.slice(command.indexOf('-c') + 1, command.indexOf('-c') + 2)[0] as string;
    // Swap `sleep infinity` for a short sleep so the test ends; a second run finds the lock taken.
    const short = script.replace('sleep infinity', 'sleep 2');
    const first = spawn('sh', ['-c', short, 'sh', fake, lock]);
    const second = spawnSync('sh', ['-c', `sleep 0.5; ${short}`, 'sh', fake, lock], { timeout: 10_000 });
    expect(second.status).toBe(1);
    first.kill();
    expect(readFileSync(join(dir, 'ran'), 'utf8')).toBe('start\nstart\n');
  });
});
