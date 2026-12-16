import type { WorktreeClosePreview } from '@iw/shared';

/** What the close dialog says will happen, in order, and which button it offers. Pure. */
export function closeSummary(preview: WorktreeClosePreview): { lines: string[]; force: boolean } {
  const { worktree, deletesFolder, problems, sessions } = preview;
  const lines = [
    deletesFolder
      ? `Deletes the folder ${worktree.path}. The branch ${worktree.branch} stays in the repo.`
      : `Closes ${worktree.path} here. The folder stays: the workbench didn't create it.`,
    sessions.length
      ? `Archives ${sessions.length === 1 ? 'a session' : `${sessions.length} sessions`} working there: ${sessions.map((s) => s.title).join(', ')}.`
      : 'No sessions are working there.',
  ];
  if (problems.length) lines.push(`It has ${problems.join(' and ')}. Deleting it loses them.`);
  return { lines, force: problems.length > 0 };
}
