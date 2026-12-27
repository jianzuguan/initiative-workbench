import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { EngineCli } from '../src/engines/types.ts';
import { parseReport, REPORT_COMMAND } from '../src/terminals/claude-sessions.ts';
import { createPtySpawner } from '../src/terminals/pty.ts';
import { installShellIntegration } from '../src/terminals/shell-integration.ts';

const findShell = (name: string) =>
  ['/bin', '/usr/bin', '/usr/local/bin', '/opt/homebrew/bin'].map((dir) => join(dir, name)).find(existsSync);

/** A home folder with a `claude` that prints how it was called, and the integration for one shell. */
function setup(shell: string, { installed = true, cli = {} as Partial<EngineCli>, zdotdir = '' } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'iw shell-'));
  const bin = join(home, 'bin');
  const program = (path: string, name: string) => {
    writeFileSync(path, `#!/bin/sh\necho "${name}<$*> key=<$ANTHROPIC_API_KEY> report=<$IW_CLAUDE_SESSION_FILE>"\n`);
    chmodSync(path, 0o755);
  };
  mkdirSync(bin);
  if (installed) program(join(bin, 'claude'), 'installed');
  program(join(home, 'own'), 'own');
  const integration = installShellIntegration({
    shell,
    folder: join(home, 'shell'),
    reports: '/reports',
    cli: { installed: 'claude', file: join(home, 'own'), args: [], unsetEnv: ['ANTHROPIC_API_KEY'], ...cli },
    ...(zdotdir ? { zdotdir: join(home, zdotdir) } : {}),
  });
  const settings = join(home, 'shell', 'claude-settings.json');
  /** Types lines into a real interactive shell and returns what it showed, once `until` shows up. */
  async function type(lines: string[], until: RegExp): Promise<string> {
    const env = { HOME: home, PATH: `${bin}:/usr/bin:/bin`, ANTHROPIC_API_KEY: 'sk-stray' };
    const pty = createPtySpawner(env, integration)({ nodeId: 'n1', cwd: home, cols: 400, rows: 50 });
    let out = '';
    let typed = false;
    pty.onData((data) => {
      out += data;
      // fish asks the terminal what it is and waits for an answer.
      if (data.includes('\x1b[0c') || data.includes('\x1b[c')) pty.write('\x1b[?6c');
      if (!typed) {
        typed = true;
        setTimeout(() => pty.write(lines.map((line) => `${line}\r`).join('')), 100);
      }
    });
    await vi.waitFor(() => expect(out).toMatch(until), { timeout: 8000 });
    pty.kill();
    return out;
  }
  return {
    home,
    integration,
    settings,
    type,
    write: (name: string, text: string) => writeFileSync(join(home, name), text),
  };
}

const rcFiles = { bash: '.bashrc', zsh: '.zshrc', fish: '.config/fish/config.fish' };

for (const name of ['bash', 'zsh', 'fish'] as const) {
  // A machine without this shell can't run it; bash is on every one that runs these tests.
  describe.runIf(findShell(name))(`claude in ${name}`, () => {
    const shell = findShell(name) as string;

    it('runs the installed claude with the hooks, without a stray key, after the user’s own startup file', async () => {
      const s = setup(shell);
      mkdirSync(join(s.home, '.config/fish'), { recursive: true });
      s.write(rcFiles[name], name === 'fish' ? 'set -gx FROM_RC yes' : 'export FROM_RC=yes');
      const out = await s.type(['echo rc=$FROM_RC', s.integration.line(['--resume', 'c 1'])], /report=<.*>/);
      expect(out).toContain('rc=yes');
      expect(out).toContain(`installed<--settings ${s.settings} --resume c 1> key=<> report=</reports/n1>`);
    }, 10_000);

    it('falls back to the engine’s own program', async () => {
      const s = setup(shell, { installed: false });
      expect(await s.type(['claude -p'], /report=<.*>/)).toContain(`own<--settings ${s.settings} -p> key=<>`);
    }, 10_000);

    it('always runs the engine’s own program when it has no installed one', async () => {
      const s = setup(shell);
      const only = setup(shell, { cli: { installed: undefined as never, args: ['it’s', 'x'] } });
      expect(s.home).not.toBe(only.home);
      expect(await only.type(['claude'], /report=<.*>/)).toContain(`own<it’s x --settings ${only.settings}>`);
    }, 10_000);

    it('leaves a claude function of the user’s own alone', async () => {
      const s = setup(shell);
      mkdirSync(join(s.home, '.config/fish'), { recursive: true });
      s.write(rcFiles[name], name === 'fish' ? 'function claude; echo mine; end' : 'claude() { echo mine; }');
      expect(await s.type(['claude'], /mine/)).not.toContain('installed<');
    }, 10_000);
  });
}

for (const name of ['bash', 'zsh'] as const) {
  describe.runIf(findShell(name))(`an alias for claude in ${name}`, () => {
    it('keeps its options and still reports', async () => {
      const s = setup(findShell(name) as string);
      s.write(rcFiles[name], `alias claude='claude --model "big one"'`);
      const out = await s.type(['claude hi'], /report=<.*>/);
      expect(out).toContain(`installed<--model big one --settings ${s.settings} hi>`);
    }, 10_000);
  });
}

describe.runIf(findShell('zsh'))('zsh startup files', () => {
  it('reads the user’s from their ZDOTDIR, and gives it back', async () => {
    const s = setup(findShell('zsh') as string, { zdotdir: 'dots' });
    mkdirSync(join(s.home, 'dots'));
    s.write('dots/.zshenv', 'E=env');
    s.write('dots/.zshrc', 'R=rc');
    const out = await s.type(['echo "$E $R [$ZDOTDIR]"'], /env rc \[/);
    expect(out).toContain(`env rc [${join(s.home, 'dots')}]`);
  }, 10_000);

  it('keeps history in the user’s home', async () => {
    const s = setup(findShell('zsh') as string);
    s.write('.zshrc', '');
    // What macOS sets in /etc/zshrc, before the user's own file.
    expect(await s.type(['echo "[$HISTFILE][$ZDOTDIR]"'], /\]\[.*\]\r/)).not.toContain('/shell/zsh]');
  }, 10_000);
});

describe('another shell', () => {
  it('starts as it is, and gets the whole command typed', () => {
    const s = setup('/usr/bin/nu');
    expect(s.integration.args).toEqual([]);
    expect(s.integration.line(['--resume', 'c1'])).toBe(
      `env -u ANTHROPIC_API_KEY '${s.home}/own' --settings '${s.settings}' --resume c1`,
    );
  });
});

describe('the hooks', () => {
  it('report prompts and starts, and stay quiet anywhere else', () => {
    const s = setup('/bin/bash');
    const { hooks } = JSON.parse(readFileSync(s.settings, 'utf8'));
    expect(Object.keys(hooks)).toEqual(['SessionStart', 'UserPromptSubmit']);
    expect(hooks.UserPromptSubmit).toEqual([{ hooks: [{ type: 'command', command: REPORT_COMMAND }] }]);
    const file = join(s.home, 'n1');
    const input = JSON.stringify({ session_id: 'c1', hook_event_name: 'UserPromptSubmit', prompt: '$HOME `x`' });
    const run = (env: object, sent = input) =>
      execFileSync('sh', ['-c', REPORT_COMMAND], {
        input: sent,
        encoding: 'utf8',
        env: { PATH: process.env.PATH, ...env },
      });
    expect(run({ IW_CLAUDE_SESSION_FILE: file, CLAUDE_PROJECT_DIR: '/my proj' })).toBe('');
    expect(parseReport(readFileSync(file, 'utf8'))).toEqual({ id: 'c1', cwd: '/my proj' });
    expect(run({ CLAUDE_PROJECT_DIR: '/p' })).toBe('');
    // More than a pipe holds: a command that left without reading it would break the pipe (EPIPE).
    expect(run({ CLAUDE_PROJECT_DIR: '/p' }, 'x'.repeat(200_000))).toBe('');
  });
});

describe('createPtySpawner', () => {
  it('runs the user’s shell as it is without the integration', async () => {
    const pty = createPtySpawner({ SHELL: '/bin/sh', PATH: '/usr/bin:/bin' })({
      nodeId: 'n',
      cwd: '/',
      cols: 80,
      rows: 24,
    });
    let out = '';
    pty.onData((data) => {
      out += data;
    });
    pty.write('echo "$TERM-$0"\r');
    await vi.waitFor(() => expect(out).toContain('xterm-256color-/bin/sh'), { timeout: 5000 });
    pty.kill();
  });
});
