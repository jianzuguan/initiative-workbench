import { describe, expect, it } from 'vitest';
import { resolvePaths } from '../src/paths.ts';

describe('resolvePaths', () => {
  it('uses XDG defaults under the home directory', () => {
    const paths = resolvePaths({}, '/home/zo');
    expect(paths).toEqual({
      config: '/home/zo/.config/initiative-workbench',
      data: '/home/zo/.local/share/initiative-workbench',
      state: '/home/zo/.local/state/initiative-workbench',
      cache: '/home/zo/.cache/initiative-workbench',
      database: '/home/zo/.local/share/initiative-workbench/workbench.db',
      initiatives: '/home/zo/.local/share/initiative-workbench/initiatives',
    });
  });

  it('honours XDG environment variables and ignores empty ones', () => {
    const paths = resolvePaths({ XDG_DATA_HOME: '/data', XDG_CONFIG_HOME: '' }, '/home/zo');
    expect(paths.data).toBe('/data/initiative-workbench');
    expect(paths.config).toBe('/home/zo/.config/initiative-workbench');
  });
});
