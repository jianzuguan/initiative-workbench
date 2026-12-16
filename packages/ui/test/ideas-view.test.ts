import type { Idea } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { ideaNote, ideasView, savesIdea } from '../src/ideas/view.ts';

const idea = (id: string, more: Partial<Idea> = {}): Idea => ({
  id,
  text: id,
  rawTranscript: null,
  source: 'typed',
  state: 'new',
  pickedUpBySessionId: null,
  createdAt: '1',
  reviewedAt: null,
  ...more,
});

describe('ideasView', () => {
  it('lists waiting ideas oldest first, and reviewed ones most recently reviewed first', () => {
    const { waiting, reviewed } = ideasView([
      idea('new-late', { createdAt: '3' }),
      idea('picked', { state: 'picked_up', reviewedAt: '5' }),
      idea('new-early', { createdAt: '2' }),
      idea('dropped', { state: 'discarded', reviewedAt: '7' }),
      idea('odd', { state: 'discarded', reviewedAt: null }),
    ]);
    expect(waiting.map((i) => i.id)).toEqual(['new-early', 'new-late']);
    expect(reviewed.map((i) => i.id)).toEqual(['dropped', 'picked', 'odd']);
  });
});

describe('ideaNote', () => {
  it('says how it was captured and what happened to it', () => {
    expect(ideaNote(idea('a'))).toBeUndefined();
    expect(ideaNote(idea('a', { source: 'voice' }))).toBe('spoken');
    expect(ideaNote(idea('a', { state: 'picked_up' }))).toBe('picked up');
    expect(ideaNote(idea('a', { source: 'voice', state: 'discarded' }))).toBe('spoken · discarded');
  });
});

describe('savesIdea', () => {
  it('saves on Ctrl+Enter or Cmd+Enter only', () => {
    expect(savesIdea({ key: 'Enter', ctrlKey: true, metaKey: false })).toBe(true);
    expect(savesIdea({ key: 'Enter', ctrlKey: false, metaKey: true })).toBe(true);
    expect(savesIdea({ key: 'Enter', ctrlKey: false, metaKey: false })).toBe(false);
    expect(savesIdea({ key: 'n', ctrlKey: true, metaKey: false })).toBe(false);
  });
});
