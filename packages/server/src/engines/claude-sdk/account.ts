import type { ClaudeLogin } from '@iw/shared';
import type { AccountStatus, EngineAccount, LoginControl } from '../types.ts';
import type { ClaudeProcess, RunClaude } from './cli.ts';

/** Time to open the link, sign in, and maybe copy a code across from another device. */
export const LOGIN_TIMEOUT_MS = 10 * 60_000;
export const STATUS_TIMEOUT_MS = 15_000;
/** Output kept while looking for the sign-in link: enough for a few screens, small enough to scan. */
const OUTPUT_CHARS = 8_000;

// biome-ignore lint/suspicious/noControlCharactersInRegex: terminal colour codes start with ESC.
const ANSI = /\u001b\[[0-9;?]*[A-Za-z]/g;
const SIGN_IN_HOSTS = new Set(['claude.ai', 'claude.com']);

export const API_KEY_NOTE =
  'Set ANTHROPIC_API_KEY in the env file, or set "authMode": "oauth" in config.json to sign in with your Claude account.';

/** Reads `claude auth status --json`. Null when the output isn't that JSON. */
export function parseAuthStatus(output: string): Omit<AccountStatus, 'note'> | null {
  // The JSON is the text from the first `{` to the last `}`; anything around it is noise. That
  // slice is either an object or not JSON at all.
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(output.slice(output.indexOf('{'), output.lastIndexOf('}') + 1));
  } catch {
    return null;
  }
  const { loggedIn, authMethod, email } = parsed;
  if (typeof loggedIn !== 'boolean') return null;
  return {
    signedIn: loggedIn,
    method: typeof authMethod === 'string' ? authMethod : 'unknown',
    email: typeof email === 'string' ? email : null,
  };
}

/**
 * The link `claude auth login` prints for signing in from any browser (claude.ai then shows a
 * code to paste back). Links that hand the sign-in back to a port on this machine are skipped:
 * they only work in a browser on the server's own machine, which Claude Code opens by itself.
 * A link counts only once whitespace follows it, so one cut between two chunks isn't taken.
 */
export function findSignInLink(output: string): string | null {
  const plain = output.replace(ANSI, '');
  for (const match of plain.matchAll(/(https:\/\/\S+)\s/g)) {
    let url: URL;
    try {
      url = new URL(match[1] as string);
    } catch {
      continue;
    }
    if (!SIGN_IN_HOSTS.has(url.hostname) || !url.pathname.endsWith('/oauth/authorize')) continue;
    if (url.searchParams.get('redirect_uri')?.startsWith('http://localhost')) continue;
    return url.toString();
  }
  return null;
}

/** The last thing Claude Code said, for a failed sign-in: its final non-empty line without colours. */
export function lastLine(output: string): string | null {
  const lines = output
    .replace(ANSI, '')
    .split(/\r?\n/)
    // Claude Code answers on the prompt's own line ("Paste code here if prompted > Couldn't log in: …").
    .map((line) => line.replace(/^\s*Paste code here[^>]*>/i, '').trim())
    .filter(Boolean);
  return lines.at(-1) ?? null;
}

/** Collects a short command's output, stopping it after `timeoutMs`. */
function collect(child: ClaudeProcess, timeoutMs: number): Promise<{ output: string; error?: Error }> {
  return new Promise((resolve) => {
    let output = '';
    const timer = setTimeout(() => {
      child.kill();
      resolve({ output, error: new Error('Claude Code took too long to answer') });
    }, timeoutMs);
    child.onOutput((text) => {
      output += text;
    });
    child.onExit((_code, error) => {
      clearTimeout(timer);
      resolve({ output, error });
    });
  });
}

/** A sign-in through Claude Code's own `claude auth login`, one at a time. */
export function createLoginControl(run: RunClaude, timeoutMs = LOGIN_TIMEOUT_MS): LoginControl {
  let state: ClaudeLogin = { state: 'idle' };
  let child: ClaudeProcess | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners: (() => void)[] = [];
  const set = (next: ClaudeLogin) => {
    state = next;
    for (const listener of listeners) listener();
  };
  const stop = () => {
    clearTimeout(timer);
    child?.kill();
    child = undefined;
  };

  return {
    state: () => state,
    onChange(listener) {
      listeners.push(listener);
    },
    start() {
      if (child) return;
      const current = run(['auth', 'login', '--claudeai']);
      child = current;
      let output = '';
      current.onOutput((text) => {
        output = `${output}${text}`.slice(-OUTPUT_CHARS);
        if (state.state !== 'waiting' || state.url || current !== child) return;
        const url = findSignInLink(output);
        if (url) set({ state: 'waiting', url });
      });
      current.onExit((code, error) => {
        // A cancelled or timed-out sign-in has already said how it ended.
        if (current !== child) return;
        clearTimeout(timer);
        child = undefined;
        if (code === 0) return set({ state: 'idle' });
        const reason = error ? `Could not run Claude Code: ${error.message}` : lastLine(output);
        set({ state: 'failed', error: reason ?? 'Claude Code could not sign in' });
      });
      timer = setTimeout(() => {
        stop();
        set({ state: 'failed', error: 'The sign-in timed out. Start it again when you are ready.' });
      }, timeoutMs);
      set({ state: 'waiting', url: null });
    },
    sendCode(code) {
      if (!child) return false;
      child.write(`${code.trim()}\n`);
      return true;
    },
    cancel() {
      if (!child && state.state === 'idle') return;
      stop();
      set({ state: 'idle' });
    },
  };
}

/**
 * Claude Code's own sign-in, as the Agent SDK's sessions will see it: the same binary and the
 * same environment, so a login made with `claude` in a terminal counts here too.
 */
export function createClaudeAccount(opts: {
  run: RunClaude;
  authMode: 'oauth' | 'api-key';
  statusTimeoutMs?: number;
  loginTimeoutMs?: number;
}): EngineAccount {
  const login = opts.authMode === 'oauth' ? createLoginControl(opts.run, opts.loginTimeoutMs) : null;
  return {
    login,
    async status() {
      const { output, error } = await collect(
        opts.run(['auth', 'status', '--json']),
        opts.statusTimeoutMs ?? STATUS_TIMEOUT_MS,
      );
      const parsed = parseAuthStatus(output);
      if (!parsed) {
        const why = error?.message ?? lastLine(output) ?? 'no answer';
        return {
          signedIn: false,
          method: 'unknown',
          email: null,
          note: `Could not ask Claude Code if it is signed in (${why}).`,
        };
      }
      const note = !parsed.signedIn && opts.authMode === 'api-key' ? API_KEY_NOTE : null;
      return { ...parsed, note };
    },
  };
}
