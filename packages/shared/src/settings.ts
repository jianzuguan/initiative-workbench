import { z } from 'zod';

/** App-wide settings, changed in the Settings dialog. */
export const Settings = z.object({
  /** Where new terminals start. null means your home folder. */
  terminalStartFolder: z.string().nullable(),
  /** The server's home folder, shown as the default. */
  home: z.string(),
});
export type Settings = z.infer<typeof Settings>;

/** null puts the setting back to its default. */
export const UpdateSettingsRequest = z.object({
  terminalStartFolder: z.string().trim().min(1).max(4096).nullable().optional(),
});
export type UpdateSettingsRequest = z.infer<typeof UpdateSettingsRequest>;
