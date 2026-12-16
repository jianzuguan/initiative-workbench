import type { Idea } from '@iw/shared';

/** Splits ideas into the ones waiting for review (oldest first, to work through) and the reviewed ones (newest first). Pure. */
export function ideasView(ideas: Idea[]): { waiting: Idea[]; reviewed: Idea[] } {
  const waiting = ideas.filter((i) => i.state === 'new').sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const reviewed = ideas
    .filter((i) => i.state !== 'new')
    .sort((a, b) => (b.reviewedAt ?? '').localeCompare(a.reviewedAt ?? ''));
  return { waiting, reviewed };
}

/** The small note beside an idea: how it was captured and, once reviewed, what happened to it. Pure. */
export function ideaNote(idea: Idea): string | undefined {
  const notes = [
    idea.source === 'voice' ? 'spoken' : undefined,
    idea.state === 'picked_up' ? 'picked up' : idea.state === 'discarded' ? 'discarded' : undefined,
  ].filter(Boolean);
  return notes.length ? notes.join(' · ') : undefined;
}

/** Whether a key press in the capture box saves it: Ctrl+Enter or Cmd+Enter, like the composer. Pure. */
export const savesIdea = (event: { key: string; ctrlKey: boolean; metaKey: boolean }) =>
  event.key === 'Enter' && (event.ctrlKey || event.metaKey);
