import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { PluginId, PluginManifest } from '@iw/shared';

/** A plugin as it is on disk; whether it is switched on is kept in the database. */
export type FoundPlugin = PluginManifest & { id: string; problem: string | null };

const MANIFEST = 'plugin.json';
const PAGE = 'index.html';

const isFile = (path: string) => statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;
const isFolder = (path: string) => statSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false;

/** Every folder in the plugins folder, by id. One that can't run says why, so a typo doesn't look like nothing happened. */
export function findPlugins(folder: string): FoundPlugin[] {
  if (!isFolder(folder)) return [];
  return readdirSync(folder)
    .filter((name) => !name.startsWith('.') && isFolder(join(folder, name)))
    .sort()
    .map((id) => readPlugin(folder, id));
}

/** The plugin's page, or undefined when there is no such plugin or it can't run. */
export function readPluginPage(folder: string, id: string): string | undefined {
  if (readPlugin(folder, id).problem !== null) return undefined;
  return readFileSync(join(folder, id, PAGE), 'utf8');
}

function readPlugin(folder: string, id: string): FoundPlugin {
  const broken = (problem: string): FoundPlugin => ({ id, name: id, description: '', place: 'main', problem });
  // Checked before the id becomes a path, so it can't point outside the plugins folder.
  if (!PluginId.safeParse(id).success) {
    return broken('Name the folder with lowercase letters, digits and dashes only');
  }
  const manifestPath = join(folder, id, MANIFEST);
  if (!isFile(manifestPath)) return broken(`It has no ${MANIFEST}`);
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(manifestPath, 'utf8'));
  } catch {
    return broken(`${MANIFEST} can't be read as JSON`);
  }
  const manifest = PluginManifest.safeParse(json);
  if (!manifest.success) {
    const field = manifest.error.issues[0]?.path.join('.');
    return broken(field ? `"${field}" in ${MANIFEST} is missing or not valid` : `${MANIFEST} must be an object`);
  }
  return { ...manifest.data, id, problem: isFile(join(folder, id, PAGE)) ? null : `It has no ${PAGE}` };
}
