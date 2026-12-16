import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

const script = join(import.meta.dirname, '../../../scripts/install-service.sh');
const repo = join(import.meta.dirname, '../../..');

/** The service file the install script would write, without installing anything. */
// The Node running the tests comes first on PATH, so the script finds that one whatever else is installed.
const rendered = (platform: string, path = '/extra/bin', more: NodeJS.ProcessEnv = {}) => {
  const env: NodeJS.ProcessEnv = { ...process.env, IW_PLATFORM: platform, HOME: '/Users/zo', ...more };
  for (const name of ['XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_STATE_HOME', 'XDG_CACHE_HOME']) {
    if (!(name in more)) delete env[name];
  }
  env.PATH = `${dirname(process.execPath)}:${path}:${process.env.PATH}`;
  return execFileSync('bash', [script, '--print'], { encoding: 'utf8', env });
};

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
    expect(plist).toContain(`<string>${dirname(process.execPath)}:/opt/homebrew/bin:`);
    expect(plist).not.toContain('XDG_');
    expect(plist).toMatch(/<key>RunAtLoad<\/key>\s*<true\/>/);
    expect(plist).toMatch(/<key>SuccessfulExit<\/key>\s*<false\/>/);
    expect(plist).toContain('<string>/Users/zo/Library/Logs/initiative-workbench.log</string>');
    expect(plist).not.toMatch(/@[A-Z]+@/);
  });

  it('escapes PATH entries that would break the plist or the substitution', () => {
    const plist = rendered('Darwin', '/a&b/<c>#d--e');
    expect(plist).toContain(':/a&amp;b/&lt;c&gt;#d--e:');
    // PATH appears only inside its <string>, never in a comment (where `--` is not allowed).
    for (const [, comment] of plist.matchAll(/<!--([\s\S]*?)-->/g)) expect(comment).not.toContain('--');
    // Every value stays inside its own <string>, with no bare & or <.
    for (const [, value] of plist.matchAll(/<string>([\s\S]*?)<\/string>/g)) {
      expect(value).not.toMatch(/<|&(?!amp;|lt;|gt;)/);
    }
  });

  it('keeps the XDG folders you set, so the service uses the same data', () => {
    const plist = rendered('Darwin', '/extra/bin', { XDG_DATA_HOME: '/Users/zo/My Data&x', XDG_CONFIG_HOME: '/c' });
    expect(plist).toMatch(/<key>XDG_CONFIG_HOME<\/key>\s*<string>\/c<\/string>/);
    expect(plist).toMatch(/<key>XDG_DATA_HOME<\/key>\s*<string>\/Users\/zo\/My Data&amp;x<\/string>\s*<\/dict>/);
    expect(plist).not.toContain('XDG_STATE_HOME');
    expect(plist).not.toContain('@XDG@');
  });
});
