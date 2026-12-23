import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PluginList } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { openDb } from '../src/db/open.ts';
import { settings } from '../src/db/schema.ts';
import { pluginRoutes } from '../src/http/plugins.ts';
import { findPlugins, readPluginPage } from '../src/plugins/folder.ts';
import { getEnabledPlugins, setPluginEnabled } from '../src/store/plugins.ts';

const CLOCK = { name: 'Clock', description: 'The time.', place: 'side' };

function pluginsFolder() {
  const root = mkdtempSync(join(tmpdir(), 'iw-plugins-'));
  const folder = join(root, 'plugins');
  mkdirSync(folder);
  const add = (id: string, files: Record<string, unknown>) => {
    mkdirSync(join(folder, id));
    for (const [name, content] of Object.entries(files)) {
      writeFileSync(join(folder, id, name), typeof content === 'string' ? content : JSON.stringify(content));
    }
  };
  return { root, folder, add };
}

const problemOf = (folder: string, id: string) => findPlugins(folder).find((p) => p.id === id)?.problem;

describe('plugins folder', () => {
  it('finds nothing when the folder does not exist', () => {
    expect(findPlugins(join(tmpdir(), 'iw-no-such-folder'))).toEqual([]);
  });

  it('lists plugin folders by id, skipping files and hidden folders', () => {
    const { folder, add } = pluginsFolder();
    add('zebra', { 'plugin.json': { name: ' Zebra ', place: 'main' }, 'index.html': 'z' });
    add('clock', { 'plugin.json': CLOCK, 'index.html': 'c' });
    add('.git', { 'plugin.json': CLOCK, 'index.html': 'c' });
    writeFileSync(join(folder, 'notes.txt'), 'x');
    expect(findPlugins(folder)).toEqual([
      { id: 'clock', ...CLOCK, problem: null },
      { id: 'zebra', name: 'Zebra', description: '', place: 'main', problem: null },
    ]);
  });

  it('says what to fix in a plugin that cannot run', () => {
    const { folder, add } = pluginsFolder();
    add('Bad Name', { 'plugin.json': CLOCK, 'index.html': 'c' });
    add('empty', {});
    add('not-json', { 'plugin.json': '{', 'index.html': 'c' });
    add('not-object', { 'plugin.json': '3', 'index.html': 'c' });
    add('wrong-place', { 'plugin.json': { ...CLOCK, place: 'top' }, 'index.html': 'c' });
    add('no-page', { 'plugin.json': CLOCK });
    expect(findPlugins(folder).find((p) => p.id === 'empty')).toEqual({
      id: 'empty',
      name: 'empty',
      description: '',
      place: 'main',
      problem: 'It has no plugin.json',
    });
    expect(problemOf(folder, 'Bad Name')).toBe('Name the folder with lowercase letters, digits and dashes only');
    expect(problemOf(folder, 'not-json')).toBe("plugin.json can't be read as JSON");
    expect(problemOf(folder, 'not-object')).toBe('plugin.json must be an object');
    expect(problemOf(folder, 'wrong-place')).toBe('"place" in plugin.json is missing or not valid');
    expect(problemOf(folder, 'no-page')).toBe('It has no index.html');
  });

  it('reads the page of a plugin that can run, and nothing outside the folder', () => {
    const { root, folder, add } = pluginsFolder();
    add('clock', { 'plugin.json': CLOCK, 'index.html': '<p>tick</p>' });
    add('no-page', { 'plugin.json': CLOCK });
    writeFileSync(join(root, 'plugin.json'), JSON.stringify(CLOCK));
    writeFileSync(join(root, 'index.html'), 'outside');
    expect(readPluginPage(folder, 'clock')).toBe('<p>tick</p>');
    expect(readPluginPage(folder, 'no-page')).toBeUndefined();
    expect(readPluginPage(folder, 'missing')).toBeUndefined();
    expect(readPluginPage(folder, '..')).toBeUndefined();
  });
});

describe('enabled plugins', () => {
  it('remembers which are on, each once', () => {
    const db = openDb(':memory:');
    expect(getEnabledPlugins(db)).toEqual([]);
    setPluginEnabled(db, 'a', true);
    setPluginEnabled(db, 'b', true);
    setPluginEnabled(db, 'a', true);
    expect(getEnabledPlugins(db)).toEqual(['b', 'a']);
    expect(db.select().from(settings).all()).toEqual([{ key: 'enabledPlugins', valueJson: '["b","a"]' }]);
    setPluginEnabled(db, 'b', false);
    expect(getEnabledPlugins(db)).toEqual(['a']);
  });
});

function setup() {
  const plugins = pluginsFolder();
  const db = openDb(':memory:');
  const app = pluginRoutes({ db, folder: plugins.folder });
  const get = async (path: string): Promise<[number, unknown]> => {
    const response = await app.request(path);
    return [response.status, await response.json()];
  };
  const patch = async (id: string, body: string): Promise<[number, unknown]> => {
    const response = await app.request(`/plugins/${id}`, { method: 'PATCH', body });
    return [response.status, await response.json()];
  };
  return { ...plugins, db, get, patch };
}

const ON = JSON.stringify({ enabled: true });
const OFF = JSON.stringify({ enabled: false });
const OFF_ERROR = { error: 'No such plugin, or it is off' };

describe('plugin routes', () => {
  it('lists plugins as off, and serves a page only while its plugin is on', async () => {
    const s = setup();
    s.add('clock', { 'plugin.json': CLOCK, 'index.html': '<p>tick</p>' });
    const clock = { id: 'clock', ...CLOCK, problem: null };
    expect(await s.get('/plugins')).toEqual([200, { folder: s.folder, plugins: [{ ...clock, enabled: false }] }]);
    expect(await s.get('/plugins/clock/page')).toEqual([404, OFF_ERROR]);
    expect(await s.patch('clock', ON)).toEqual([200, { ...clock, enabled: true }]);
    expect(await s.get('/plugins')).toEqual([200, { folder: s.folder, plugins: [{ ...clock, enabled: true }] }]);
    expect(await s.get('/plugins/clock/page')).toEqual([200, { html: '<p>tick</p>' }]);
    expect(await s.patch('clock', OFF)).toEqual([200, { ...clock, enabled: false }]);
    expect(await s.get('/plugins/clock/page')).toEqual([404, OFF_ERROR]);
  });

  it('refuses unknown plugins, broken ones and bad bodies', async () => {
    const s = setup();
    s.add('no-page', { 'plugin.json': CLOCK });
    expect(await s.patch('missing', ON)).toEqual([404, { error: 'Unknown plugin' }]);
    expect(await s.patch('no-page', ON)).toEqual([409, { error: 'It has no index.html' }]);
    expect(await s.patch('no-page', '{}')).toEqual([400, { error: 'Say whether the plugin is enabled' }]);
    expect(await s.patch('no-page', 'x')).toEqual([400, { error: 'Say whether the plugin is enabled' }]);
    expect(getEnabledPlugins(s.db)).toEqual([]);
  });

  it('shows a plugin that broke after it was switched on as off', async () => {
    const s = setup();
    s.add('no-page', { 'plugin.json': CLOCK });
    setPluginEnabled(s.db, 'no-page', true);
    const [, list] = await s.get('/plugins');
    expect((list as PluginList).plugins[0]?.enabled).toBe(false);
    expect(await s.get('/plugins/no-page/page')).toEqual([404, OFF_ERROR]);
    expect((await s.patch('no-page', OFF))[0]).toBe(200);
  });
});
