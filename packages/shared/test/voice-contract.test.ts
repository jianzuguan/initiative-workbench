import { describe, expect, it } from 'vitest';
import {
  CreateVocabularyTermRequest,
  MAX_AUDIO_BASE64,
  MAX_RECORDING_SECONDS,
  TranscribeRequest,
  Transcript,
  VocabularyTerm,
} from '../src/index.ts';

const ok = (schema: { safeParse(value: unknown): { success: boolean } }, value: unknown) =>
  schema.safeParse(value).success;

describe('voice contract', () => {
  it('trims vocabulary words and bounds them', () => {
    expect(CreateVocabularyTermRequest.parse({ term: ' Hono ', hint: ' a framework ' })).toEqual({
      term: 'Hono',
      hint: 'a framework',
    });
    expect(ok(CreateVocabularyTermRequest, { term: '   ' })).toBe(false);
    expect(ok(CreateVocabularyTermRequest, { term: 'x'.repeat(100) })).toBe(true);
    expect(ok(CreateVocabularyTermRequest, { term: 'x'.repeat(101) })).toBe(false);
    expect(ok(CreateVocabularyTermRequest, { term: 'x', hint: 'h'.repeat(300) })).toBe(true);
    expect(ok(CreateVocabularyTermRequest, { term: 'x', hint: ` ${'h'.repeat(300)} ` })).toBe(true);
    expect(ok(CreateVocabularyTermRequest, { term: 'x', hint: 'h'.repeat(301) })).toBe(false);
    expect(ok(VocabularyTerm, { id: '1', term: 'Hono', hint: null })).toBe(true);
    expect(ok(VocabularyTerm, { id: '1', term: 'Hono' })).toBe(false);
  });

  it('takes a recording of up to five minutes, base64-encoded', () => {
    // 16 kHz, 16-bit mono WAV, base64 (4 characters per 3 bytes) plus its header, must fit.
    expect(Math.ceil(((MAX_RECORDING_SECONDS * 16_000 * 2 + 44) * 4) / 3)).toBeLessThan(MAX_AUDIO_BASE64);
    expect(ok(TranscribeRequest, { audio: 'UklGRg==' })).toBe(true);
    expect(ok(TranscribeRequest, { audio: '' })).toBe(false);
    expect(ok(TranscribeRequest, { audio: 'A'.repeat(MAX_AUDIO_BASE64) })).toBe(true);
    expect(ok(TranscribeRequest, { audio: 'A'.repeat(MAX_AUDIO_BASE64 + 1) })).toBe(false);
    expect(ok(TranscribeRequest, {})).toBe(false);
  });

  it('returns what was heard and a tidy version', () => {
    expect(ok(Transcript, { raw: 'um hi', tidy: 'Hi.' })).toBe(true);
    expect(ok(Transcript, { raw: 'um hi' })).toBe(false);
  });
});
