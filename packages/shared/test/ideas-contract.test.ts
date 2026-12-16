import { describe, expect, it } from 'vitest';
import { CreateIdeaRequest, Idea, IdeaState, UpdateIdeaRequest } from '../src/index.ts';

const ok = (schema: { safeParse(value: unknown): { success: boolean } }, value: unknown) =>
  schema.safeParse(value).success;

describe('ideas contract', () => {
  it('names the review states', () => {
    expect(IdeaState.options).toEqual(['new', 'picked_up', 'discarded']);
  });

  it('defaults a new idea to typed, trims it, and bounds its size', () => {
    expect(CreateIdeaRequest.parse({ text: ' x ' })).toEqual({ text: 'x', source: 'typed' });
    expect(ok(CreateIdeaRequest, { text: '' })).toBe(false);
    expect(ok(CreateIdeaRequest, { text: 'x'.repeat(10_001) })).toBe(false);
    expect(ok(CreateIdeaRequest, { text: 'x', rawTranscript: 'y'.repeat(20_001) })).toBe(false);
    expect(ok(CreateIdeaRequest, { text: 'x', rawTranscript: 'y'.repeat(20_000), source: 'voice' })).toBe(true);
  });

  it('checks edits and stored ideas', () => {
    expect(ok(UpdateIdeaRequest, {})).toBe(true);
    expect(ok(UpdateIdeaRequest, { state: 'done' })).toBe(false);
    const idea = {
      id: 'i',
      text: 't',
      rawTranscript: null,
      source: 'typed',
      state: 'new',
      pickedUpBySessionId: null,
      createdAt: 'c',
      reviewedAt: null,
    };
    expect(Idea.parse(idea)).toEqual(idea);
    expect(ok(Idea, { ...idea, state: undefined })).toBe(false);
  });
});
