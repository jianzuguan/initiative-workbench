import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Settings } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { openDb } from '../src/db/open.ts';
import { settings } from '../src/db/schema.ts';
import { settingsRoutes } from '../src/http/settings.ts';
import { parseStartFolder, terminalStartFolder } from '../src/settings/start-folder.ts';
import { getTerminalStartFolder, getThemeMode, listThemes, setTerminalStartFolder } from '../src/store/settings.ts';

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

const themeDefaults = { themeMode: 'dark', lightTheme: null, darkTheme: null, customThemes: [] } as const;

function setup() {
  const db = openDb(':memory:');
  const home = mkdtempSync(join(tmpdir(), 'iw-home-'));
  const app = settingsRoutes({ db, home });
  const call = async (method: string, body?: unknown, path = '/settings'): Promise<[number, unknown]> => {
    const response = await app.request(path, {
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
    expect(await s.call('GET')).toEqual([200, { ...themeDefaults, terminalStartFolder: null, home: s.home }]);
  });

  it('saves a folder that exists, with ~ expanded', async () => {
    const s = setup();
    mkdirSync(join(s.home, 'code'));
    const saved: Settings = {
      ...themeDefaults,
      customThemes: [],
      terminalStartFolder: join(s.home, 'code'),
      home: s.home,
    };
    expect(await s.call('PATCH', { terminalStartFolder: '~/code/' })).toEqual([200, saved]);
    expect(await s.call('GET')).toEqual([200, saved]);
    expect(await s.call('PATCH', {})).toEqual([200, saved]);
  });

  it('goes back to home on null', async () => {
    const s = setup();
    await s.call('PATCH', { terminalStartFolder: s.home });
    expect(await s.call('PATCH', { terminalStartFolder: null })).toEqual([
      200,
      { ...themeDefaults, terminalStartFolder: null, home: s.home },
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

describe('theme settings', () => {
  const midnight = {
    title: 'Midnight',
    base: 'dark',
    tokens: { '--background': '#1b1430', '--foreground': '#e8e0ff' },
  } as const;
  const make = async (s: ReturnType<typeof setup>, theme: object = midnight) => {
    const [status, body] = await s.call('POST', theme, '/themes');
    expect(status).toBe(201);
    const settings = body as Settings;
    return { settings, id: settings.customThemes.at(-1)?.id as string };
  };

  it('saves the mode and a theme for each, leaving the rest alone', async () => {
    const s = setup();
    expect(await s.call('PATCH', { themeMode: 'system', lightTheme: 'a' })).toEqual([
      200,
      { ...themeDefaults, terminalStartFolder: null, home: s.home, themeMode: 'system', lightTheme: 'a' },
    ]);
    await s.call('PATCH', { darkTheme: 'b' });
    expect((await s.call('GET'))[1]).toMatchObject({ themeMode: 'system', lightTheme: 'a', darkTheme: 'b' });
    await s.call('PATCH', { lightTheme: null, darkTheme: null });
    expect((await s.call('GET'))[1]).toMatchObject({ themeMode: 'system', lightTheme: null, darkTheme: null });
    expect(await s.call('PATCH', { themeMode: 'sepia' })).toEqual([400, { error: 'Not a valid setting' }]);
  });

  it('adds a theme and starts using it for its mode only', async () => {
    const s = setup();
    const { settings, id } = await make(s);
    expect(id).toMatch(/^custom:/);
    expect(settings).toMatchObject({ lightTheme: null, darkTheme: id, customThemes: [{ id, ...midnight }] });
    const second = await make(s, { ...midnight, title: 'Dusk' });
    expect(second.settings.customThemes.map((t) => t.title)).toEqual(['Midnight', 'Dusk']);
    expect(second.settings.darkTheme).toBe(second.id);
  });

  it('changes a theme but not its mode', async () => {
    const s = setup();
    const other = await make(s, { ...midnight, title: 'Dusk' });
    const { id } = await make(s);
    const tokens = { ...midnight.tokens, '--primary': '#ff7ad9' };
    const [status, body] = await s.call('PUT', { title: 'Pink', base: 'light', tokens }, `/themes/${id}`);
    expect(status).toBe(200);
    expect((body as Settings).customThemes).toEqual([
      { ...midnight, title: 'Dusk', id: other.id },
      { id, title: 'Pink', base: 'dark', tokens },
    ]);
  });

  it('removes a theme, going back to the built-in one only where it was in use', async () => {
    const s = setup();
    const first = await make(s);
    const second = await make(s);
    expect((await s.call('DELETE', undefined, `/themes/${first.id}`))[1]).toMatchObject({ darkTheme: second.id });
    const [status, body] = await s.call('DELETE', undefined, `/themes/${second.id}`);
    expect([status, body]).toEqual([200, { ...themeDefaults, terminalStartFolder: null, home: s.home }]);
  });

  it('refuses an unreadable theme, a bad colour, a bad body and an unknown id', async () => {
    const s = setup();
    const faint = { ...midnight, tokens: { '--background': '#777777', '--foreground': '#888888' } };
    expect(await s.call('POST', faint, '/themes')).toEqual([
      400,
      { error: 'Text on the background is too faint: contrast 1.2, needs 4.5' },
    ]);
    const { id } = await make(s);
    const named = { title: 'x', tokens: { ...midnight.tokens, '--card': 'red' } };
    expect(await s.call('PUT', named, `/themes/${id}`)).toEqual([
      400,
      { error: '"red" is not a hex colour, like #1b1430' },
    ]);
    expect((await s.call('POST', 'not json', '/themes'))[0]).toBe(400);
    expect((await s.call('PUT', 'not json', `/themes/${id}`))[0]).toBe(400);
    expect(await s.call('PUT', midnight, '/themes/nope')).toEqual([404, { error: 'Not found' }]);
    expect(await s.call('DELETE', undefined, '/themes/nope')).toEqual([404, { error: 'Not found' }]);
    expect(listThemes(s.db)).toHaveLength(1);
  });

  it('uses the defaults when what is stored makes no sense', () => {
    const db = openDb(':memory:');
    db.insert(settings).values({ key: 'themeMode', valueJson: '"sepia"' }).run();
    db.insert(settings).values({ key: 'customThemes', valueJson: '[{}]' }).run();
    expect(getThemeMode(db)).toBe('dark');
    expect(listThemes(db)).toEqual([]);
  });
});
