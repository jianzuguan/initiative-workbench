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
      worktrees: '/home/zo/.local/share/initiative-workbench/worktrees',
      plugins: '/home/zo/.local/share/initiative-workbench/plugins',
      whisper: '/home/zo/.local/share/initiative-workbench/whisper',
      voiceTmp: '/home/zo/.cache/initiative-workbench/voice',
      shell: '/home/zo/.local/state/initiative-workbench/shell',
      claudeSessions: '/home/zo/.local/state/initiative-workbench/claude-sessions',
      fakeTranscripts: '/home/zo/.local/state/initiative-workbench/fake-transcripts',
    });
  });

  it('honours XDG environment variables and ignores empty ones', () => {
    const paths = resolvePaths({ XDG_DATA_HOME: '/data', XDG_CONFIG_HOME: '' }, '/home/zo');
    expect(paths.data).toBe('/data/initiative-workbench');
    expect(paths.config).toBe('/home/zo/.config/initiative-workbench');
  });

  it('reads each XDG variable for its own directory', () => {
    const paths = resolvePaths(
      { XDG_CONFIG_HOME: '/c', XDG_DATA_HOME: '/d', XDG_STATE_HOME: '/s', XDG_CACHE_HOME: '/k' },
      '/home/zo',
    );
    expect([paths.config, paths.data, paths.state, paths.cache]).toEqual([
      '/c/initiative-workbench',
      '/d/initiative-workbench',
      '/s/initiative-workbench',
      '/k/initiative-workbench',
    ]);
  });
});
