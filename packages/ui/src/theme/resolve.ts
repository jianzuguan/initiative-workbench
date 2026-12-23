import { completeColors, type Settings, type Theme, type ThemeBase, type ThemeColors } from '@iw/shared';

export type ThemeSettings = Pick<Settings, 'themeMode' | 'lightTheme' | 'darkTheme' | 'customThemes'>;

/** Light or dark right now: the chosen mode, or the computer's own under "system". */
export function currentBase(mode: Settings['themeMode'], systemDark: boolean): ThemeBase {
  if (mode !== 'system') return mode;
  return systemDark ? 'dark' : 'light';
}

/** The theme filling a mode's slot. Undefined means the built-in one, also when the theme is gone. */
export function themeFor(settings: ThemeSettings, base: ThemeBase): Theme | undefined {
  const id = base === 'dark' ? settings.darkTheme : settings.lightTheme;
  return settings.customThemes.find((t) => t.id === id && t.base === base);
}

/** Every colour to paint over the built-in ones, or undefined for none. */
export function colorsFor(settings: ThemeSettings, base: ThemeBase): ThemeColors | undefined {
  const theme = themeFor(settings, base);
  return theme && completeColors(theme.tokens);
}
