import type { Idea } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { ideaNote, ideasView, ideaTooLong, savesIdea } from '../src/ideas/view.ts';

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

describe('ideaTooLong', () => {
  it('allows ideas up to the limits the server keeps', () => {
    expect(ideaTooLong('x'.repeat(10_000), 'y'.repeat(20_000))).toBeUndefined();
    expect(ideaTooLong(`  ${'x'.repeat(10_000)}  `, undefined)).toBeUndefined();
  });

  it('says why when the text or what was heard is too long', () => {
    expect(ideaTooLong('x'.repeat(10_001), undefined)).toBe("It's too long to save: 10,000 characters at most.");
    expect(ideaTooLong('short', 'y'.repeat(20_001))).toBe(
      'Too much was recorded for one idea: save it in parts, or clear the box and start again.',
    );
  });
});
