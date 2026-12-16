import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const script = join(import.meta.dirname, '../../../scripts/install-service.sh');
const repo = join(import.meta.dirname, '../../..');

/** The service file the install script would write, without installing anything. */
const rendered = (platform: string, path = '/usr/bin:/bin') =>
  execFileSync('bash', [script, '--print'], {
    encoding: 'utf8',
    env: { ...process.env, IW_PLATFORM: platform, PATH: `${path}:${process.env.PATH}`, HOME: '/Users/zo' },
  });

describe('service files', () => {
  it('writes a systemd user unit that runs the server from this checkout', () => {
    const unit = rendered('Linux');
    expect(unit).toContain(`ExecStart=${process.execPath} ${repo}/packages/server/src/main.ts`);
    expect(unit).toContain(`WorkingDirectory=${repo}`);
    expect(unit).not.toContain('@');
  });

  it('writes a launchd agent that starts at login, restarts on crashes and keeps your PATH', () => {
    const plist = rendered('Darwin', '/opt/homebrew/bin');
    expect(plist).toContain('<string>com.initiative-workbench.server</string>');
    expect(plist).toContain(`<string>${process.execPath}</string>`);
    expect(plist).toContain(`<string>${repo}/packages/server/src/main.ts</string>`);
    expect(plist).toMatch(/<key>PATH<\/key>\s*<string>\/opt\/homebrew\/bin:/);
    expect(plist).toMatch(/<key>RunAtLoad<\/key>\s*<true\/>/);
    expect(plist).toMatch(/<key>SuccessfulExit<\/key>\s*<false\/>/);
    expect(plist).toContain('<string>/Users/zo/Library/Logs/initiative-workbench.log</string>');
    expect(plist).not.toMatch(/@[A-Z]+@/);
  });

  it('escapes PATH entries that would break the plist or the substitution', () => {
    const plist = rendered('Darwin', '/a&b/<c>#d');
    expect(plist).toContain('/a&amp;b/&lt;c&gt;#d:');
    // Every value stays inside its own <string>, with no bare & or <.
    for (const [, value] of plist.matchAll(/<string>([\s\S]*?)<\/string>/g)) {
      expect(value).not.toMatch(/<|&(?!amp;|lt;|gt;)/);
    }
  });
});
