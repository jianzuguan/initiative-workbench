import type { UpdateSettingsRequest } from '@iw/shared';

/**
 * What Save sends for the terminal start folder: an empty box means home (null), and nothing is sent
 * when the box already says what is saved.
 */
export function startFolderChange(typed: string, saved: string | null): UpdateSettingsRequest | undefined {
  const folder = typed.trim() || null;
  return folder === saved ? undefined : { terminalStartFolder: folder };
}
