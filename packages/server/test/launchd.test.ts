import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { type Launchctl, loginService, SERVICE_LABEL } from '../src/launchd.ts';

const target = `gui/501/${SERVICE_LABEL}`;

/** A Mac home with the service installed, and a launchctl that answers from `job`. */
function mac(job: { loaded: boolean; pid?: number; refuses?: string }) {
  const home = mkdtempSync(join(tmpdir(), 'iw-launchd-'));
  const agents = join(home, 'Library/LaunchAgents');
  mkdirSync(agents, { recursive: true });
  const plist = join(agents, `${SERVICE_LABEL}.plist`);
  writeFileSync(plist, '');
  const calls: string[][] = [];
  const run: Launchctl = (args) => {
    calls.push(args);
    if (args[0] === job.refuses) return { status: 5, stdout: '' };
    if (args[0] === 'print') {
      const pid = job.pid ? `\tpid = ${job.pid}\n` : '';
      return job.loaded
        ? { status: 0, stdout: `${target} = {\n\tstate = x\n${pid}\tlast exit code = 0\n}\n` }
        : { status: 113, stdout: '' };
    }
    if (args[0] === 'bootstrap') job.loaded = true;
    if (args[0] === 'bootout') job.loaded = false;
    return { status: 0, stdout: '' };
  };
  const service = loginService({ platform: 'darwin', home, uid: 501, run });
  if (!service) throw new Error('no service');
  return { home, plist, calls, service };
}

describe('the macOS login service', () => {
  it('is there only on a Mac where it was installed', () => {
    const { home, service } = mac({ loaded: false });
    expect(service.log).toBe(join(home, 'Library/Logs/initiative-workbench.log'));
    expect(loginService({ platform: 'linux', home })).toBeUndefined();
    expect(loginService({ platform: 'darwin', home: join(home, 'other') })).toBeUndefined();
  });

  it('has the name and log file the install script uses', () => {
    const script = readFileSync(join(import.meta.dirname, '../../../scripts/install-service.sh'), 'utf8');
    expect(script).toContain(`label="${SERVICE_LABEL}"`);
    expect(script).toContain('log="$HOME/Library/Logs/initiative-workbench.log"');
  });

  it('says whether launchd holds the job, and which process it runs', () => {
    expect(mac({ loaded: false }).service.loaded()).toBe(false);
    expect(mac({ loaded: false }).service.pid()).toBeUndefined();
    expect(mac({ loaded: true }).service.loaded()).toBe(true);
    expect(mac({ loaded: true }).service.pid()).toBeUndefined();
    expect(mac({ loaded: true, pid: 4242 }).service.pid()).toBe(4242);
  });

  it('starts a loaded job, and loads one that was shut down first', () => {
    const idle = mac({ loaded: true });
    expect(idle.service.start()).toBe(true);
    expect(idle.calls).toEqual([
      ['print', target],
      ['kickstart', target],
    ]);
    const gone = mac({ loaded: false });
    expect(gone.service.start()).toBe(true);
    expect(gone.calls).toEqual([
      ['print', target],
      ['bootstrap', 'gui/501', gone.plist],
      ['kickstart', target],
    ]);
  });

  it('says when launchd will not run it', () => {
    expect(mac({ loaded: false, refuses: 'bootstrap' }).service.start()).toBe(false);
    expect(mac({ loaded: true, refuses: 'kickstart' }).service.start()).toBe(false);
  });

  it('unloads the job, so launchd cannot restart it', () => {
    const { service, calls } = mac({ loaded: true, pid: 7 });
    service.unload();
    expect(calls).toEqual([['bootout', target]]);
    expect(service.loaded()).toBe(false);
  });
});
