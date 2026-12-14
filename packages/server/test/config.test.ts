import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Config, checkAuth, loadConfig } from '../src/config.ts';
import { resolvePaths } from '../src/paths.ts';

const oauth = Config.parse({});
const apiKeyMode = Config.parse({ authMode: 'api-key' });

describe('checkAuth', () => {
  it('refuses oauth mode when ANTHROPIC_API_KEY is set', () => {
    expect(checkAuth(oauth, { ANTHROPIC_API_KEY: 'sk-x' })).toHaveLength(1);
  });

  it('treats an empty ANTHROPIC_API_KEY as unset', () => {
    expect(checkAuth(oauth, { ANTHROPIC_API_KEY: '' })).toEqual([]);
  });

  it('allows the key when api-key mode is chosen explicitly', () => {
    expect(checkAuth(apiKeyMode, { ANTHROPIC_API_KEY: 'sk-x' })).toEqual([]);
  });

  it('passes with no key in oauth mode', () => {
    expect(checkAuth(oauth, {})).toEqual([]);
  });
});

describe('loadConfig', () => {
  it('uses defaults when there is no config file, and reads one when there is', () => {
    const home = mkdtempSync(join(tmpdir(), 'iw-config-'));
    const paths = resolvePaths({}, home);
    expect(loadConfig(paths)).toEqual({ host: '127.0.0.1', port: 4317, authMode: 'oauth', engine: 'fake' });
    mkdirSync(paths.config, { recursive: true });
    writeFileSync(join(paths.config, 'config.json'), JSON.stringify({ port: 5000 }));
    expect(loadConfig(paths).port).toBe(5000);
  });
});
