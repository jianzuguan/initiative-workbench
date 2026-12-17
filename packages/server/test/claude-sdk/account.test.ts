import { existsSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  API_KEY_NOTE,
  createClaudeAccount,
  createLoginControl,
  findSignInLink,
  LOGIN_TIMEOUT_MS,
  lastLine,
  parseAuthStatus,
  STATUS_TIMEOUT_MS,
} from '../../src/engines/claude-sdk/account.ts';
import { type ClaudeProcess, claudeBinary } from '../../src/engines/claude-sdk/cli.ts';

/** A `claude` command stand-in: the test prints output and ends it; it records input and kills. */
function fakeClaude() {
  const runs: {
    args: string[];
    written: string[];
    killed: number;
    print(text: string): void;
    exit(code: number | null, error?: Error): void;
  }[] = [];
  const run = (args: string[]): ClaudeProcess => {
    const outputs: ((text: string) => void)[] = [];
    const exits: ((code: number | null, error?: Error) => void)[] = [];
    const record = {
      args,
      written: [] as string[],
      killed: 0,
      print: (text: string) => {
        for (const listener of outputs) listener(text);
      },
      exit: (code: number | null, error?: Error) => {
        for (const listener of exits) listener(code, error);
      },
    };
    runs.push(record);
    return {
      onOutput: (listener) => outputs.push(listener),
      onExit: (listener) => exits.push(listener),
      write: (text) => record.written.push(text),
      kill: () => {
        record.killed += 1;
      },
    };
  };
  return { run, runs, last: () => runs.at(-1) as (typeof runs)[number] };
}

const LINK = 'https://claude.ai/oauth/authorize?z-abc123';
const LOCAL_LINK =
  'https://claude.com/cai/oauth/authorize?code=true&redirect_uri=http%3A%2F%2Flocalhost%3A33723%2Fcallback&state=s';
const LOGIN_OUTPUT = `Opening browser to sign in…\nIf the browser didn't open, visit:\n${LINK}\nPaste code here if prompted > `;

afterEach(() => {
  vi.useRealTimers();
});

describe('parseAuthStatus', () => {
  it('reads what `claude auth status --json` prints, signed in or not', () => {
    expect(parseAuthStatus('{"loggedIn": false, "authMethod": "none", "apiProvider": "firstParty"}')).toEqual({
      signedIn: false,
      method: 'none',
      email: null,
    });
    expect(
      parseAuthStatus('noise\n{"loggedIn": true, "authMethod": "claude.ai", "email": "zo@example.com"}\n'),
    ).toEqual({ signedIn: true, method: 'claude.ai', email: 'zo@example.com' });
    expect(parseAuthStatus('{"loggedIn": true, "authMethod": 3, "email": null}')).toEqual({
      signedIn: true,
      method: 'unknown',
      email: null,
    });
  });

  it('gives up on anything that is not that JSON', () => {
    for (const output of [
      '',
      'command not found',
      '} {',
      '{ nope }',
      'null',
      '[1]',
      '5}',
      '{"loggedIn": "yes"}',
      '{}',
    ]) {
      expect(parseAuthStatus(output)).toBeNull();
    }
  });
});

describe('findSignInLink', () => {
  it('finds the link for any browser, past colour codes', () => {
    expect(findSignInLink(LOGIN_OUTPUT)).toBe(LINK);
    expect(findSignInLink(`\u001b[2mvisit:\u001b[0m\n\u001b[36m${LINK}\u001b[39m\n`)).toBe(LINK);
    expect(findSignInLink('go to https://claude.com/cai/oauth/authorize?x=1 now')).toBe(
      'https://claude.com/cai/oauth/authorize?x=1',
    );
  });

  it('waits until the whole link has arrived', () => {
    expect(findSignInLink('visit:\nhttps://claude.ai/oauth/autho')).toBeNull();
    expect(findSignInLink(`visit:\n${LINK}`)).toBeNull();
  });

  it('skips links that only work in a browser on the server, and other sites', () => {
    expect(findSignInLink(`${LOCAL_LINK}\n`)).toBeNull();
    expect(findSignInLink(`${LOCAL_LINK}\n${LINK}\n`)).toBe(LINK);
    expect(findSignInLink('https://evil.example/oauth/authorize?x \n')).toBeNull();
    const elsewhere =
      'https://claude.ai/oauth/authorize?redirect_uri=https%3A%2F%2Fplatform.claude.com%2Foauth%2Fcode%2Fcallback';
    expect(findSignInLink(`${elsewhere}\n`)).toBe(elsewhere);
    expect(findSignInLink('https://claude.ai/login \n')).toBeNull();
    expect(findSignInLink('https://[nope \n')).toBeNull();
  });
});

describe('lastLine', () => {
  it("is Claude Code's last words, without colours or the paste prompt", () => {
    expect(lastLine('one\n\u001b[31mLogin failed: denied\u001b[0m\r\n\nPaste code here if prompted > ')).toBe(
      'Login failed: denied',
    );
    expect(lastLine("Paste code here if prompted > Couldn't log in: That code wasn't accepted.\n")).toBe(
      "Couldn't log in: That code wasn't accepted.",
    );
    expect(lastLine('  Paste code here if prompted >   Login successful\n')).toBe('Login successful');
    expect(lastLine('  \n')).toBeNull();
  });
});

describe('createLoginControl', () => {
  it("runs Claude Code's own subscription sign-in and shows its link", () => {
    const claude = fakeClaude();
    const login = createLoginControl(claude.run);
    const changes = vi.fn();
    login.onChange(changes);
    expect(login.state()).toEqual({ state: 'idle' });
    login.start();
    expect(claude.last().args).toEqual(['auth', 'login', '--claudeai']);
    expect(login.state()).toEqual({ state: 'waiting', url: null });
    expect(changes).toHaveBeenCalledTimes(1);
    claude.last().print("Opening browser to sign in…\nIf the browser didn't open, visit:\n");
    claude.last().print(`${LINK}\nPaste code here if prompted > `);
    expect(login.state()).toEqual({ state: 'waiting', url: LINK });
    expect(changes).toHaveBeenCalledTimes(2);
    // Later output doesn't replace the link or announce it again.
    claude.last().print(`https://claude.ai/oauth/authorize?z-other\n`);
    expect(login.state()).toEqual({ state: 'waiting', url: LINK });
    expect(changes).toHaveBeenCalledTimes(2);
  });

  it('runs one sign-in at a time', () => {
    const claude = fakeClaude();
    const login = createLoginControl(claude.run);
    login.start();
    login.start();
    expect(claude.runs).toHaveLength(1);
  });

  it('passes the pasted code to Claude Code and is signed in when it finishes', () => {
    const claude = fakeClaude();
    const login = createLoginControl(claude.run);
    expect(login.sendCode('early')).toBe(false);
    login.start();
    claude.last().print(LOGIN_OUTPUT);
    expect(login.sendCode('  code#state  ')).toBe(true);
    expect(claude.last().written).toEqual(['code#state\n']);
    claude.last().exit(0);
    expect(login.state()).toEqual({ state: 'idle' });
    expect(login.sendCode('late')).toBe(false);
  });

  it("says why a sign-in failed, in Claude Code's words", () => {
    const claude = fakeClaude();
    const login = createLoginControl(claude.run);
    login.start();
    claude.last().print(`${LOGIN_OUTPUT}\nOAuth error: invalid code\n`);
    claude.last().exit(1);
    expect(login.state()).toEqual({ state: 'failed', error: 'OAuth error: invalid code' });
    login.start();
    claude.last().exit(1);
    expect(login.state()).toEqual({ state: 'failed', error: 'Claude Code could not sign in' });
    login.start();
    claude.last().exit(null, new Error('spawn claude ENOENT'));
    expect(login.state()).toEqual({ state: 'failed', error: 'Could not run Claude Code: spawn claude ENOENT' });
  });

  it('can start again after a failure', () => {
    const claude = fakeClaude();
    const login = createLoginControl(claude.run);
    login.start();
    claude.last().exit(1);
    login.start();
    expect(claude.runs).toHaveLength(2);
    expect(login.state()).toEqual({ state: 'waiting', url: null });
  });

  it('cancels by stopping Claude Code; its exit afterwards changes nothing', () => {
    const claude = fakeClaude();
    const login = createLoginControl(claude.run);
    const changes = vi.fn();
    login.onChange(changes);
    login.cancel();
    expect(changes).not.toHaveBeenCalled();
    login.start();
    const first = claude.last();
    login.cancel();
    expect(first.killed).toBe(1);
    expect(login.state()).toEqual({ state: 'idle' });
    expect(changes).toHaveBeenCalledTimes(2);
    first.print(LOGIN_OUTPUT);
    first.exit(null);
    expect(login.state()).toEqual({ state: 'idle' });
    expect(changes).toHaveBeenCalledTimes(2);
    expect(login.sendCode('x')).toBe(false);
  });

  it('a cancelled sign-in cannot touch the next one', () => {
    const claude = fakeClaude();
    const login = createLoginControl(claude.run);
    login.start();
    const first = claude.last();
    login.cancel();
    login.start();
    first.print(LOGIN_OUTPUT);
    first.exit(1);
    expect(login.state()).toEqual({ state: 'waiting', url: null });
  });

  it('clears a failure when cancelled', () => {
    const claude = fakeClaude();
    const login = createLoginControl(claude.run);
    login.start();
    claude.last().exit(1);
    login.cancel();
    expect(login.state()).toEqual({ state: 'idle' });
  });

  it('gives up after the timeout, and not before', () => {
    vi.useFakeTimers();
    const claude = fakeClaude();
    const login = createLoginControl(claude.run);
    login.start();
    vi.advanceTimersByTime(LOGIN_TIMEOUT_MS - 1);
    expect(login.state().state).toBe('waiting');
    vi.advanceTimersByTime(1);
    expect(claude.last().killed).toBe(1);
    expect(login.state()).toEqual({
      state: 'failed',
      error: 'The sign-in timed out. Start it again when you are ready.',
    });
    claude.last().exit(null);
    expect(login.state().state).toBe('failed');
  });

  it('stops the timer once the sign-in ends', () => {
    vi.useFakeTimers();
    const claude = fakeClaude();
    const login = createLoginControl(claude.run, 1000);
    login.start();
    claude.last().exit(0);
    vi.advanceTimersByTime(5000);
    expect(login.state()).toEqual({ state: 'idle' });
    expect(claude.last().killed).toBe(0);
    login.start();
    login.cancel();
    vi.advanceTimersByTime(5000);
    expect(login.state()).toEqual({ state: 'idle' });
  });
});

describe('createClaudeAccount', () => {
  it("asks Claude Code whether it's signed in", async () => {
    const claude = fakeClaude();
    const account = createClaudeAccount({ run: claude.run, authMode: 'oauth' });
    const status = account.status();
    expect(claude.last().args).toEqual(['auth', 'status', '--json']);
    claude.last().print('{"loggedIn": true, ');
    claude.last().print('"authMethod": "claude.ai", "email": "zo@example.com"}\n');
    claude.last().exit(0);
    expect(await status).toEqual({ signedIn: true, method: 'claude.ai', email: 'zo@example.com', note: null });
    expect(account.login).not.toBeNull();
  });

  it('reads the status even though Claude Code exits 1 when signed out', async () => {
    const claude = fakeClaude();
    const account = createClaudeAccount({ run: claude.run, authMode: 'oauth' });
    const status = account.status();
    claude.last().print('{"loggedIn": false, "authMethod": "none"}');
    claude.last().exit(1);
    expect(await status).toEqual({ signedIn: false, method: 'none', email: null, note: null });
  });

  it('reports a status it could not read as signed out, with why', async () => {
    const claude = fakeClaude();
    const account = createClaudeAccount({ run: claude.run, authMode: 'oauth' });
    const missing = account.status();
    claude.last().exit(null, new Error('spawn claude ENOENT'));
    expect(await missing).toEqual({
      signedIn: false,
      method: 'unknown',
      email: null,
      note: 'Could not ask Claude Code if it is signed in (spawn claude ENOENT).',
    });
    const odd = account.status();
    claude.last().print('Something went wrong\n');
    claude.last().exit(2);
    expect((await odd).note).toBe('Could not ask Claude Code if it is signed in (Something went wrong).');
    const silent = account.status();
    claude.last().exit(2);
    expect((await silent).note).toBe('Could not ask Claude Code if it is signed in (no answer).');
  });

  it('stops a status check that hangs', async () => {
    vi.useFakeTimers();
    const claude = fakeClaude();
    const account = createClaudeAccount({ run: claude.run, authMode: 'oauth' });
    const status = account.status();
    vi.advanceTimersByTime(STATUS_TIMEOUT_MS - 1);
    expect(claude.last().killed).toBe(0);
    vi.advanceTimersByTime(1);
    expect(claude.last().killed).toBe(1);
    expect((await status).note).toBe(
      'Could not ask Claude Code if it is signed in (Claude Code took too long to answer).',
    );
  });

  it('in API key mode, offers no sign-in and says what to set instead', async () => {
    const claude = fakeClaude();
    const account = createClaudeAccount({ run: claude.run, authMode: 'api-key' });
    expect(account.login).toBeNull();
    const signedOut = account.status();
    claude.last().print('{"loggedIn": false, "authMethod": "none"}');
    claude.last().exit(1);
    expect((await signedOut).note).toBe(API_KEY_NOTE);
    expect(API_KEY_NOTE).toContain('ANTHROPIC_API_KEY');
    const signedIn = account.status();
    claude.last().print('{"loggedIn": true, "authMethod": "api_key"}');
    claude.last().exit(0);
    expect((await signedIn).note).toBeNull();
  });
});

describe('claudeBinary', () => {
  it('finds the Claude Code binary the Agent SDK installed for this machine', () => {
    const binary = claudeBinary();
    expect(binary).not.toBe('claude');
    expect(existsSync(binary)).toBe(true);
    expect(binary).toContain(`claude-agent-sdk-${process.platform}-${process.arch}`);
  });

  it('falls back to claude on PATH for a platform with no binary installed', () => {
    expect(claudeBinary('aix', 'ppc64')).toBe('claude');
    expect(claudeBinary('win32', 'arm64')).toBe('claude');
  });
});
