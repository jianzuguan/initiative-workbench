import { isAbsolute, join, normalize } from 'node:path';

/**
 * Turns what was typed for the terminal start folder into an absolute path: `~` and `~/…` mean the
 * home folder, anything else must already be absolute. Pure: whether the folder exists is checked
 * by the caller.
 */
export function parseStartFolder(input: string, home: string): { path: string } | { problem: string } {
  const typed = input.trim();
  const expanded = typed === '~' ? home : typed.startsWith('~/') ? join(home, typed.slice(2)) : typed;
  if (!isAbsolute(expanded)) return { problem: 'Use a full path, like /home/you/code or ~/code' };
  const path = normalize(expanded);
  // "/home/you/code/" and "/home/you/code" are the same folder; keep one spelling (but never strip "/").
  return { path: path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path };
}

/** The folder a new terminal starts in: the setting, or home when it isn't set. */
export function terminalStartFolder(setting: string | null, home: string): string {
  return setting ?? home;
}
