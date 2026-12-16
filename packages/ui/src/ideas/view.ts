import { IDEA_TEXT_MAX, type Idea, RAW_TRANSCRIPT_MAX } from '@iw/shared';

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

/**
 * Why an idea can't be saved as it is, or undefined when it can. Spoken text is added to the box
 * without the box's own length limit, so a few long recordings can go past what the server keeps. Pure.
 */
export function ideaTooLong(text: string, heard: string | undefined): string | undefined {
  if (text.trim().length > IDEA_TEXT_MAX)
    return `It's too long to save: ${IDEA_TEXT_MAX.toLocaleString('en')} characters at most.`;
  if ((heard ?? '').length > RAW_TRANSCRIPT_MAX)
    return 'Too much was recorded for one idea: save it in parts, or clear the box and start again.';
  return undefined;
}

/** Whether a key press in the capture box saves it: Ctrl+Enter or Cmd+Enter, like the composer. Pure. */
export const savesIdea = (event: { key: string; ctrlKey: boolean; metaKey: boolean }) =>
  event.key === 'Enter' && (event.ctrlKey || event.metaKey);
