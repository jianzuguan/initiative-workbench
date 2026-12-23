import { z } from 'zod';
import { Theme, ThemeMode } from './theme.ts';

/** App-wide settings, changed in the Settings dialog. */
export const Settings = z.object({
  /** Where new terminals start. null means your home folder. */
  terminalStartFolder: z.string().nullable(),
  /** The server's home folder, shown as the default. */
  home: z.string(),
  themeMode: ThemeMode,
  /** The theme used in light mode, by id. null, or an id nobody provides, means the built-in one. */
  lightTheme: z.string().nullable(),
  darkTheme: z.string().nullable(),
  customThemes: z.array(Theme),
});
export type Settings = z.infer<typeof Settings>;

const themeId = z.string().min(1).max(200);

/** null puts the setting back to its default. */
export const UpdateSettingsRequest = z.object({
  terminalStartFolder: z.string().trim().min(1).max(4096).nullable().optional(),
  themeMode: ThemeMode.optional(),
  lightTheme: themeId.nullable().optional(),
  darkTheme: themeId.nullable().optional(),
});
export type UpdateSettingsRequest = z.infer<typeof UpdateSettingsRequest>;
