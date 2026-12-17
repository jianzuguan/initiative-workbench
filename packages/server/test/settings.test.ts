import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Settings } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { openDb } from '../src/db/open.ts';
import { settings } from '../src/db/schema.ts';
import { settingsRoutes } from '../src/http/settings.ts';
import { parseStartFolder, terminalStartFolder } from '../src/settings/start-folder.ts';
import { getTerminalStartFolder, setTerminalStartFolder } from '../src/store/settings.ts';

describe('parseStartFolder', () => {
  const home = '/home/zo';
  it('takes an absolute path as typed, trimmed and tidied', () => {
    expect(parseStartFolder('  /srv/code  ', home)).toEqual({ path: '/srv/code' });
    expect(parseStartFolder('/srv//code/./x/../', home)).toEqual({ path: '/srv/code' });
    expect(parseStartFolder('/', home)).toEqual({ path: '/' });
  });

  it('reads ~ as the home folder', () => {
    expect(parseStartFolder('~', home)).toEqual({ path: '/home/zo' });
    expect(parseStartFolder('~/code/', home)).toEqual({ path: '/home/zo/code' });
  });

  it('refuses a relative path, including ~user', () => {
    const problem = { problem: 'Use a full path, like /home/you/code or ~/code' };
    expect(parseStartFolder('code', home)).toEqual(problem);
    expect(parseStartFolder('./code', home)).toEqual(problem);
    expect(parseStartFolder('~other/code', home)).toEqual(problem);
  });

  it('starts terminals at home unless a folder is set', () => {
    expect(terminalStartFolder(null, home)).toBe(home);
    expect(terminalStartFolder('/srv', home)).toBe('/srv');
  });
});

describe('settings store', () => {
  it('saves, replaces and forgets the start folder', () => {
    const db = openDb(':memory:');
    expect(getTerminalStartFolder(db)).toBeNull();
    setTerminalStartFolder(db, '/a');
    setTerminalStartFolder(db, '/b');
    expect(getTerminalStartFolder(db)).toBe('/b');
    expect(db.select().from(settings).all()).toEqual([{ key: 'terminalStartFolder', valueJson: '"/b"' }]);
    setTerminalStartFolder(db, null);
    expect(getTerminalStartFolder(db)).toBeNull();
    expect(db.select().from(settings).all()).toEqual([]);
  });

  it('treats a stored value that is not a string as unset', () => {
    const db = openDb(':memory:');
    db.insert(settings).values({ key: 'terminalStartFolder', valueJson: '42' }).run();
    expect(getTerminalStartFolder(db)).toBeNull();
  });
});

function setup() {
  const db = openDb(':memory:');
  const home = mkdtempSync(join(tmpdir(), 'iw-home-'));
  const app = settingsRoutes({ db, home });
  const call = async (method: string, body?: unknown): Promise<[number, unknown]> => {
    const response = await app.request('/settings', {
      method,
      headers: { 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    });
    return [response.status, await response.json()];
  };
  return { db, home, call };
}

describe('settings routes', () => {
  it('starts with no folder set, and says where home is', async () => {
    const s = setup();
    expect(await s.call('GET')).toEqual([200, { terminalStartFolder: null, home: s.home }]);
  });

  it('saves a folder that exists, with ~ expanded', async () => {
    const s = setup();
    mkdirSync(join(s.home, 'code'));
    const saved: Settings = { terminalStartFolder: join(s.home, 'code'), home: s.home };
    expect(await s.call('PATCH', { terminalStartFolder: '~/code/' })).toEqual([200, saved]);
    expect(await s.call('GET')).toEqual([200, saved]);
    expect(await s.call('PATCH', {})).toEqual([200, saved]);
  });

  it('goes back to home on null', async () => {
    const s = setup();
    await s.call('PATCH', { terminalStartFolder: s.home });
    expect(await s.call('PATCH', { terminalStartFolder: null })).toEqual([
      200,
      { terminalStartFolder: null, home: s.home },
    ]);
  });

  it('refuses a missing folder, a file, a relative path and bad bodies, keeping the old value', async () => {
    const s = setup();
    await s.call('PATCH', { terminalStartFolder: s.home });
    writeFileSync(join(s.home, 'notes.txt'), 'x');
    const missing = join(s.home, 'nope');
    expect(await s.call('PATCH', { terminalStartFolder: missing })).toEqual([
      400,
      { error: `There is no folder at ${missing}` },
    ]);
    expect((await s.call('PATCH', { terminalStartFolder: join(s.home, 'notes.txt') }))[0]).toBe(400);
    expect(await s.call('PATCH', { terminalStartFolder: 'code' })).toEqual([
      400,
      { error: 'Use a full path, like /home/you/code or ~/code' },
    ]);
    expect(await s.call('PATCH', { terminalStartFolder: '  ' })).toEqual([400, { error: 'Not a valid setting' }]);
    expect(await s.call('PATCH', { terminalStartFolder: 3 })).toEqual([400, { error: 'Not a valid setting' }]);
    expect(await s.call('PATCH', 'not json')).toEqual([400, { error: 'Not a valid setting' }]);
    expect(getTerminalStartFolder(s.db)).toBe(s.home);
  });
});
