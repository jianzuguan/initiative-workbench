import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/**
 * The macOS login service (`scripts/install-service.sh`), seen by `pnpm workbench`. launchd restarts the
 * server when it dies badly, so shutting it down for good means taking the job out of launchd
 * (`bootout`), not only ending the process. The installed file stays, so it still starts at the next login.
 */
export type LoginService = {
  /** Where launchd sends the server's output. */
  log: string;
  /** Whether launchd holds the job, running or not. */
  loaded(): boolean;
  /** The process launchd runs for the job, if one is running. */
  pid(): number | undefined;
  /** Has launchd run the server. False when it won't (no desktop login, over SSH say). */
  start(): boolean;
  /** Takes the job out of launchd, which ends its process (SIGTERM) and doesn't restart it. */
  unload(): void;
};

export type Launchctl = (args: string[]) => { status: number | null; stdout: string };

/** The name in service/launchd/ and scripts/install-service.sh. */
export const SERVICE_LABEL = 'com.initiative-workbench.server';

const launchctl: Launchctl = (args) => spawnSync('/bin/launchctl', args, { encoding: 'utf8', timeout: 10_000 });

/** The login service on this Mac, or undefined when it isn't installed (or this isn't a Mac). */
export function loginService(
  options: { platform?: string; home?: string; uid?: number; run?: Launchctl } = {},
): LoginService | undefined {
  const { platform = process.platform, home = homedir(), uid = process.getuid?.(), run = launchctl } = options;
  const plist = join(home, 'Library/LaunchAgents', `${SERVICE_LABEL}.plist`);
  if (platform !== 'darwin' || !existsSync(plist)) return undefined;
  const domain = `gui/${uid}`;
  const target = `${domain}/${SERVICE_LABEL}`;
  const ok = (args: string[]) => run(args).status === 0;
  const loaded = () => ok(['print', target]);
  return {
    log: join(home, 'Library/Logs/initiative-workbench.log'),
    loaded,
    pid() {
      const pid = /^\s*pid = (\d+)$/m.exec(run(['print', target]).stdout)?.[1];
      return pid ? Number(pid) : undefined;
    },
    start: () => (loaded() || ok(['bootstrap', domain, plist])) && ok(['kickstart', target]),
    unload: () => void run(['bootout', target]),
  };
}
