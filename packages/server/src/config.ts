import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { z } from 'zod';
import type { Paths } from './paths.ts';

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1']);

export const Config = z.object({
  host: z.string().default('127.0.0.1'),
  port: z.number().int().min(0).max(65535).default(4317),
  /**
   * `oauth` uses your Claude subscription: Claude Code's own sign-in (from the app or `claude`), or
   * CLAUDE_CODE_OAUTH_TOKEN if set. `api-key` uses ANTHROPIC_API_KEY.
   */
  authMode: z.enum(['oauth', 'api-key']).default('oauth'),
  /** `claude-sdk` runs real Claude Code sessions; `fake` is a scripted engine for tests and UI work. */
  engine: z.enum(['fake', 'claude-sdk']).default('claude-sdk'),
  /** How often to check work items' PRs on GitHub with the `gh` CLI. 0 turns it off. */
  prPollMinutes: z.number().min(0).max(1440).default(5),
  /** Speech to text with whisper.cpp. `model` defaults to `<data>/whisper/ggml-base.en.bin`. */
  voice: z
    .object({
      whisperBinary: z.string().default('whisper-cli'),
      model: z.string().optional(),
      language: z.string().default('en'),
      /** The model for "Polish with Claude": small and quick is enough for tidying a few sentences. */
      polishModel: z.string().default('haiku'),
    })
    .default({ whisperBinary: 'whisper-cli', language: 'en', polishModel: 'haiku' }),
});
export type Config = z.infer<typeof Config>;

/** Reads `<config dir>/config.json`; a missing file means all defaults. */
export function loadConfig(paths: Paths): Config {
  let raw: unknown = {};
  try {
    raw = JSON.parse(readFileSync(join(paths.config, 'config.json'), 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  return Config.parse(raw);
}

/**
 * The process environment plus `<config dir>/env` (KEY=value lines, where secrets such as
 * IW_SERVER_TOKEN live). Variables already set in the process win over the file.
 */
export function loadEnv(paths: Paths, env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  let file: Record<string, string> = {};
  try {
    file = parseEnv(readFileSync(join(paths.config, 'env'), 'utf8')) as Record<string, string>;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  // An empty variable in the shell (e.g. `export CLAUDE_CODE_OAUTH_TOKEN=`) must not hide the file's value.
  const set = Object.fromEntries(Object.entries(env).filter(([, value]) => value));
  return { ...file, ...set };
}

/**
 * The address to listen on. Inside the Docker image (`IW_CONTAINER=1`) a loopback host means "this
 * machine" as seen from outside the container: compose publishes the port on the host's loopback
 * only, so the server listens on every interface of the container, or the published port could
 * never reach it. Any other host, and anywhere outside the image, is used as configured.
 */
export function listenHost(config: Config, env: NodeJS.ProcessEnv): string {
  return env.IW_CONTAINER === '1' && LOOPBACK.has(config.host) ? '0.0.0.0' : config.host;
}

/** A server token: long, and safe to carry in a WebSocket subprotocol (no spaces or separators). */
const SERVER_TOKEN = /^[A-Za-z0-9_-]{32,}$/;

/**
 * Reasons not to start: the API open to other machines without a server token, or an API key that
 * would silently bill instead of the subscription. Claude's own sign-in is not one: the server
 * starts signed out and the app offers to sign in. Returns a list of problems; empty means OK.
 */
export function checkAuth(config: Config, env: NodeJS.ProcessEnv, envFile = '<config dir>/env'): string[] {
  const problems: string[] = [];
  // The API runs Claude sessions and shells: only this machine may reach it, unless every
  // request must carry the server token.
  const token = env.IW_SERVER_TOKEN;
  if (token !== undefined && !SERVER_TOKEN.test(token)) {
    problems.push(
      `IW_SERVER_TOKEN in ${envFile} is too weak: use at least 32 letters, digits, "-" or "_". ` +
        'Make one with `openssl rand -hex 32`.',
    );
  }
  if (!LOOPBACK.has(config.host) && !token) {
    problems.push(
      `"host" is "${config.host}", which other machines could reach. ` +
        `Set IW_SERVER_TOKEN in ${envFile} first (see docs/running.md, Remote access), ` +
        'or use 127.0.0.1 (or localhost / ::1).',
    );
  }
  if (config.authMode === 'oauth' && env.ANTHROPIC_API_KEY) {
    problems.push(
      'ANTHROPIC_API_KEY is set, which would override your Claude subscription. ' +
        'Unset it, or set "authMode": "api-key" in config.json if you really want API billing.',
    );
  }
  return problems;
}
