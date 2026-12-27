import { type FSWatcher, mkdirSync, readFileSync, rmSync, watch } from 'node:fs';
import { join } from 'node:path';
import type { Conversation } from '../engines/types.ts';

/**
 * What Claude Code's hooks run in a terminal: writes its project folder, then the hook's JSON, to the file the
 * terminal was given. Renamed into place, so a reader never sees half of it. Prints nothing: what a prompt hook
 * prints would be added to the conversation. With no file to write it still reads the JSON: leaving early would break
 * the pipe Claude Code is writing to.
 */
export const REPORT_COMMAND =
  'if [ -z "$IW_CLAUDE_SESSION_FILE" ]; then cat > /dev/null; else t="$IW_CLAUDE_SESSION_FILE.$$.tmp"; ' +
  '{ printf "%s\\n" "$CLAUDE_PROJECT_DIR"; cat; } > "$t" && mv "$t" "$IW_CLAUDE_SESSION_FILE"; fi';

/**
 * The conversation a report names, or undefined when there is nothing to follow yet: a conversation just started (or
 * cleared) has no transcript until its first prompt, so it could not be resumed. Pure.
 */
export function parseReport(text: string): Conversation | undefined {
  const end = text.indexOf('\n');
  const cwd = text.slice(0, end);
  let hook: { session_id?: unknown; hook_event_name?: unknown; source?: unknown };
  try {
    hook = JSON.parse(text.slice(end + 1));
  } catch {
    return undefined;
  }
  const hasTranscript =
    hook.hook_event_name === 'UserPromptSubmit' ||
    (hook.hook_event_name === 'SessionStart' && hook.source === 'resume');
  if (!hasTranscript || typeof hook.session_id !== 'string' || !cwd.startsWith('/')) return undefined;
  return { id: hook.session_id, cwd };
}

export type ClaudeSessions = {
  /** Reads a terminal's report now, if there is one, rather than when the watcher gets to it. */
  check(nodeId: string): void;
  close(): void;
};

/** Watches `folder` for reports (one file per node, named by its id) and passes each on once. */
export function watchClaudeSessions(
  folder: string,
  onReport: (nodeId: string, conversation: Conversation) => void,
): ClaudeSessions {
  // Reports can quote a prompt, so only the user may read them; each is deleted once read.
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const check = (nodeId: string) => {
    const file = join(folder, nodeId);
    let text: string;
    try {
      text = readFileSync(file, 'utf8');
    } catch {
      return; // Already read, or not written.
    }
    rmSync(file, { force: true });
    const conversation = parseReport(text);
    if (conversation) onReport(nodeId, conversation);
  };
  const watcher: FSWatcher = watch(folder, (_, name) => {
    if (name && !name.endsWith('.tmp')) check(name);
  });
  return { check, close: () => watcher.close() };
}
