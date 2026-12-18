import { describe, expect, it } from 'vitest';
import { startFolderChange } from '../src/settings/form.ts';

describe('startFolderChange', () => {
  it('sends a newly typed folder, trimmed', () => {
    expect(startFolderChange(' /srv/code ', null)).toEqual({ terminalStartFolder: '/srv/code' });
    expect(startFolderChange('/b', '/a')).toEqual({ terminalStartFolder: '/b' });
  });

  it('sends null (home) for an empty box', () => {
    expect(startFolderChange('  ', '/a')).toEqual({ terminalStartFolder: null });
  });

  it('sends nothing when the box matches what is saved', () => {
    expect(startFolderChange('', null)).toBeUndefined();
    expect(startFolderChange(' /a ', '/a')).toBeUndefined();
  });
});
