import { describe, expect, it } from 'vitest';
import { Settings, UpdateSettingsRequest } from '../src/settings.ts';

describe('settings contract', () => {
  it('describes the start folder, null meaning home', () => {
    const settings = {
      terminalStartFolder: null,
      home: '/home/zo',
      themeMode: 'system',
      lightTheme: null,
      darkTheme: 'custom:1',
      customThemes: [],
    };
    expect(Settings.parse(settings)).toEqual(settings);
    expect(Settings.safeParse({ ...settings, home: undefined }).success).toBe(false);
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

  it('takes a mode and a theme for each, null meaning the built-in one', () => {
    const change = { themeMode: 'light', lightTheme: 'custom:1', darkTheme: null };
    expect(UpdateSettingsRequest.parse(change)).toEqual(change);
    expect(UpdateSettingsRequest.safeParse({ themeMode: 'sepia' }).success).toBe(false);
    expect(UpdateSettingsRequest.safeParse({ lightTheme: '' }).success).toBe(false);
    expect(UpdateSettingsRequest.safeParse({ darkTheme: 'a'.repeat(200) }).success).toBe(true);
    expect(UpdateSettingsRequest.safeParse({ darkTheme: 'a'.repeat(201) }).success).toBe(false);
  });
});
