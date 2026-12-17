import { describe, expect, it } from 'vitest';
import { Settings, UpdateSettingsRequest } from '../src/settings.ts';

describe('settings contract', () => {
  it('describes the start folder, null meaning home', () => {
    expect(Settings.parse({ terminalStartFolder: null, home: '/home/zo' })).toEqual({
      terminalStartFolder: null,
      home: '/home/zo',
    });
    expect(Settings.safeParse({ terminalStartFolder: '/srv' }).success).toBe(false);
  });

  it('takes a trimmed folder, null, or nothing', () => {
    expect(UpdateSettingsRequest.parse({ terminalStartFolder: ' /srv ' })).toEqual({ terminalStartFolder: '/srv' });
    expect(UpdateSettingsRequest.parse({ terminalStartFolder: null })).toEqual({ terminalStartFolder: null });
    expect(UpdateSettingsRequest.parse({})).toEqual({});
  });

  it('refuses a blank or over-long folder', () => {
    expect(UpdateSettingsRequest.safeParse({ terminalStartFolder: '   ' }).success).toBe(false);
    expect(UpdateSettingsRequest.safeParse({ terminalStartFolder: `/${'a'.repeat(4095)}` }).success).toBe(true);
    expect(UpdateSettingsRequest.safeParse({ terminalStartFolder: `/${'a'.repeat(4096)}` }).success).toBe(false);
  });
});
