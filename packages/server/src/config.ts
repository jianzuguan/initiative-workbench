import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { Paths } from './paths.ts';

export const Config = z.object({
  host: z.string().default('127.0.0.1'),
  port: z.number().int().min(0).max(65535).default(4317),
  /** `oauth` uses CLAUDE_CODE_OAUTH_TOKEN (your subscription); `api-key` uses ANTHROPIC_API_KEY. */
  authMode: z.enum(['oauth', 'api-key']).default('oauth'),
  engine: z.enum(['fake']).default('fake'),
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
 * Refuses to run when an API key would silently override the subscription token.
 * Returns a list of problems; empty means OK.
 */
export function checkAuth(config: Config, env: NodeJS.ProcessEnv): string[] {
  const problems: string[] = [];
  if (config.authMode === 'oauth' && env.ANTHROPIC_API_KEY) {
    problems.push(
      'ANTHROPIC_API_KEY is set, which would override your subscription token. ' +
        'Unset it, or set "authMode": "api-key" in config.json if you really want API billing.',
    );
  }
  return problems;
}
