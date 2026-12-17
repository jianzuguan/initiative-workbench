import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Config, checkAuth, listenHost, loadConfig, loadEnv } from '../src/config.ts';
import { resolvePaths } from '../src/paths.ts';

const oauth = Config.parse({});
const apiKeyMode = Config.parse({ authMode: 'api-key' });

describe('listenHost', () => {
  it('listens on every container interface only inside the image, and only for a loopback host', () => {
    for (const host of ['127.0.0.1', 'localhost', '::1']) {
      const config = Config.parse({ host });
      expect(listenHost(config, {})).toBe(host);
      expect(listenHost(config, { IW_CONTAINER: '0' })).toBe(host);
      expect(listenHost(config, { IW_CONTAINER: 'true' })).toBe(host);
      expect(listenHost(config, { IW_CONTAINER: '1' })).toBe('0.0.0.0');
    }
    // A host you chose for other machines keeps needing the server token, container or not.
    const tailnet = Config.parse({ host: '100.64.0.7' });
    expect(listenHost(tailnet, { IW_CONTAINER: '1' })).toBe('100.64.0.7');
    expect(checkAuth(tailnet, { IW_CONTAINER: '1' })).toHaveLength(1);
  });
});

describe('checkAuth', () => {
  it('refuses a host other machines could reach unless requests need the server token', () => {
    for (const host of ['127.0.0.1', 'localhost', '::1']) {
      expect(checkAuth(Config.parse({ host, engine: 'fake' }), {})).toEqual([]);
    }
    expect(checkAuth(Config.parse({ host: '0.0.0.0', engine: 'fake' }), {}, '/cfg/env')).toEqual([
      '"host" is "0.0.0.0", which other machines could reach. Set IW_SERVER_TOKEN in /cfg/env first ' +
        '(see docs/running.md, Remote access), or use 127.0.0.1 (or localhost / ::1).',
    ]);
    const serverToken = { IW_SERVER_TOKEN: 'a'.repeat(32) };
    expect(checkAuth(Config.parse({ host: '0.0.0.0', engine: 'fake' }), serverToken)).toEqual([]);
    expect(checkAuth(Config.parse({ host: '100.64.0.7', engine: 'fake' }), serverToken)).toEqual([]);
  });

  it('refuses a server token that is short or could not travel in a WebSocket subprotocol', () => {
    const fake = Config.parse({ engine: 'fake' });
    expect(checkAuth(fake, { IW_SERVER_TOKEN: `${'aB3_-'.repeat(7)}xy` })).toEqual([]);
    for (const weak of [
      '',
      'a'.repeat(31),
      `=${'a'.repeat(32)}`,
      `${'a'.repeat(32)} b`,
      `${'a'.repeat(32)},b`,
      `${'a'.repeat(32)}=`,
    ]) {
      expect(checkAuth(fake, { IW_SERVER_TOKEN: weak }, '/cfg/env')).toEqual([
        'IW_SERVER_TOKEN in /cfg/env is too weak: use at least 32 letters, digits, "-" or "_". ' +
          'Make one with `openssl rand -hex 32`.',
      ]);
    }
    // On an open host, a weak token is reported once, as weak (that alone stops the server).
    expect(checkAuth(Config.parse({ host: '0.0.0.0', engine: 'fake' }), { IW_SERVER_TOKEN: 'short' })).toEqual([
      expect.stringContaining('too weak'),
    ]);
  });

  it('explains how to fix a stray ANTHROPIC_API_KEY', () => {
    expect(checkAuth(oauth, { ANTHROPIC_API_KEY: 'sk-x' })).toEqual([
      'ANTHROPIC_API_KEY is set, which would override your Claude subscription. ' +
        'Unset it, or set "authMode": "api-key" in config.json if you really want API billing.',
    ]);
  });

  it('treats an empty ANTHROPIC_API_KEY as unset', () => {
    expect(checkAuth(oauth, { ANTHROPIC_API_KEY: '' })).toEqual([]);
  });

  it('allows the key when api-key mode is chosen explicitly', () => {
    expect(checkAuth(apiKeyMode, { ANTHROPIC_API_KEY: 'sk-x' })).toEqual([]);
  });

  it('starts without any Claude credentials: the app signs in later', () => {
    expect(checkAuth(oauth, {})).toEqual([]);
    expect(checkAuth(apiKeyMode, {})).toEqual([]);
    expect(checkAuth(oauth, { CLAUDE_CODE_OAUTH_TOKEN: 'tok' })).toEqual([]);
    expect(checkAuth(Config.parse({ engine: 'fake' }), {})).toEqual([]);
  });
});

describe('loadConfig', () => {
  it('uses defaults when there is no config file, and reads one when there is', () => {
    const home = mkdtempSync(join(tmpdir(), 'iw-config-'));
    const paths = resolvePaths({}, home);
    expect(loadConfig(paths)).toEqual({
      host: '127.0.0.1',
      port: 4317,
      authMode: 'oauth',
      engine: 'claude-sdk',
      prPollMinutes: 5,
      voice: { whisperBinary: 'whisper-cli', language: 'en', polishModel: 'haiku' },
    });
    mkdirSync(paths.config, { recursive: true });
    writeFileSync(join(paths.config, 'config.json'), JSON.stringify({ port: 5000, voice: { model: '/m.bin' } }));
    expect(loadConfig(paths).port).toBe(5000);
    expect(loadConfig(paths).voice).toEqual({
      whisperBinary: 'whisper-cli',
      model: '/m.bin',
      language: 'en',
      polishModel: 'haiku',
    });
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

describe('loadEnv', () => {
  it('reads <config>/env, with the process environment taking precedence', () => {
    const home = mkdtempSync(join(tmpdir(), 'iw-env-'));
    const paths = resolvePaths({}, home);
    expect(loadEnv(paths, { A: '1' })).toEqual({ A: '1' });
    mkdirSync(paths.config, { recursive: true });
    writeFileSync(join(paths.config, 'env'), 'CLAUDE_CODE_OAUTH_TOKEN=from-file\nA=file\n');
    expect(loadEnv(paths, { A: '1' })).toEqual({ CLAUDE_CODE_OAUTH_TOKEN: 'from-file', A: '1' });
    // An empty shell variable doesn't hide the file's value.
    expect(loadEnv(paths, { CLAUDE_CODE_OAUTH_TOKEN: '' }).CLAUDE_CODE_OAUTH_TOKEN).toBe('from-file');
  });
});
