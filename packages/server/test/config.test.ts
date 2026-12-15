import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Config, checkAuth, loadConfig } from '../src/config.ts';
import { resolvePaths } from '../src/paths.ts';

const oauth = Config.parse({});
const apiKeyMode = Config.parse({ authMode: 'api-key' });

describe('checkAuth', () => {
  it('explains how to fix a stray ANTHROPIC_API_KEY', () => {
    expect(checkAuth(oauth, { ANTHROPIC_API_KEY: 'sk-x' })[0]).toMatch(/override your subscription token.*authMode/s);
  });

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

  it('reports a config file it cannot read or parse instead of using defaults', () => {
    const home = mkdtempSync(join(tmpdir(), 'iw-config-'));
    const paths = resolvePaths({}, home);
    mkdirSync(join(paths.config, 'config.json'), { recursive: true });
    expect(() => loadConfig(paths)).toThrow(/EISDIR/);
    const other = resolvePaths({}, mkdtempSync(join(tmpdir(), 'iw-config-')));
    mkdirSync(other.config, { recursive: true });
    writeFileSync(join(other.config, 'config.json'), '{ nope');
    expect(() => loadConfig(other)).toThrow(SyntaxError);
  });

  it('accepts only the known auth modes and engines', () => {
    expect(Config.parse({ authMode: 'api-key' }).authMode).toBe('api-key');
    expect(Config.safeParse({ authMode: '' }).success).toBe(false);
    expect(Config.parse({ engine: 'fake' }).engine).toBe('fake');
    expect(Config.safeParse({ engine: 'other' }).success).toBe(false);
  });
});
