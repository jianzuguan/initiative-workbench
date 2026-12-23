// `pnpm workbench start|stop|restart|status`: runs the server in the background (see background.ts).
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import {
  type Launch,
  rememberStartCommand,
  start,
  status,
  stop,
  windowsDesktopEntry,
  wslDistro,
} from './background.ts';
import { loadConfig, loadEnv } from './config.ts';
import { loginService } from './launchd.ts';
import { resolvePaths } from './paths.ts';

const paths = resolvePaths();
const launch: Launch = {
  paths,
  config: loadConfig(paths),
  token: loadEnv(paths, process.env).IW_SERVER_TOKEN,
  entry: join(import.meta.dirname, 'main.ts'),
  service: loginService(),
};
const command = process.argv[2] ?? 'status';

/** `%USERPROFILE%\\.config\\initiative-workbench` seen from WSL, where the Windows window reads desktop.json. */
function windowsConfigDir(): string | undefined {
  const run = (file: string, args: string[]) =>
    execFileSync(file, args, {
      cwd: '/mnt/c',
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 10_000,
    }).trim();
  try {
    const profile = run('cmd.exe', ['/d', '/c', 'echo %USERPROFILE%']);
    return join(run('wslpath', ['-u', profile]), '.config', 'initiative-workbench');
  } catch {
    console.error(
      'Could not find your Windows user folder (is WSL interop on?), so the Windows window was not set up.',
    );
    return undefined;
  }
}

async function doStart(): Promise<number> {
  const result = await start(launch);
  switch (result.kind) {
    case 'already':
      console.log(`Already running at ${result.url} (pid ${result.pid}).`);
      break;
    case 'started':
      console.log(`Started at ${result.url} (pid ${result.pid}). It keeps running when you close this terminal.`);
      console.log(`Logs: ${result.log}`);
      break;
    case 'occupied':
      console.error(`Something else answers at ${result.url} (HTTP ${result.status}). Is IW_SERVER_TOKEN right?`);
      return 1;
    case 'failed':
      console.error(`The server did not start (exit code ${result.exitCode ?? 'none yet'}). See ${result.log}`);
      return 1;
  }
  const cli = join(import.meta.dirname, 'background-cli.ts');
  if (rememberStartCommand(paths.config, { start: [process.execPath, cli, 'start'] })) {
    console.log(`The desktop window will now start it too when it finds none (${join(paths.config, 'desktop.json')}).`);
  }
  const distro = wslDistro(process.env);
  const windowsConfig = distro && windowsConfigDir();
  if (distro && windowsConfig) {
    const entry = windowsDesktopEntry({
      distro,
      node: process.execPath,
      cli,
      port: launch.config.port,
      env: process.env,
    });
    if (rememberStartCommand(windowsConfig, entry)) {
      console.log(
        `The Windows desktop window will start it in WSL (${distro}) too (${join(windowsConfig, 'desktop.json')}).`,
      );
    }
  }
  return 0;
}

async function doStop(): Promise<number> {
  const result = await stop(launch);
  switch (result.kind) {
    case 'not-running':
      console.log(`Not running at ${result.url}.`);
      return 0;
    case 'stopped':
      console.log(`Stopped (pid ${result.pid}).`);
      return 0;
    case 'stuck':
      console.error(`Asked pid ${result.pid} to stop, and it is still running.`);
      return 1;
    case 'occupied':
      console.error(`Something else answers at ${result.url} (HTTP ${result.status}); not stopping it.`);
      return 1;
  }
}

async function main(): Promise<number> {
  switch (command) {
    case 'start':
      return doStart();
    case 'stop':
      return doStop();
    case 'restart': {
      const stopped = await doStop();
      return stopped === 0 ? doStart() : stopped;
    }
    case 'status': {
      const now = await status(launch);
      if (now.state === 'running') console.log(`Running (pid ${now.pid}, version ${now.version}).`);
      else if (now.state === 'none') console.log('Not running.');
      else console.log(`Something else answers (HTTP ${now.status}).`);
      return now.state === 'running' ? 0 : 3;
    }
    default:
      console.error('Usage: pnpm workbench start|stop|restart|status');
      return 2;
  }
}

process.exit(await main());
