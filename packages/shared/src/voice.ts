import { z } from 'zod';

/** A word whisper should expect and the tidy-up should spell this way. */
export const VocabularyTerm = z.object({ id: z.string(), term: z.string(), hint: z.string().nullable() });
export type VocabularyTerm = z.infer<typeof VocabularyTerm>;

export const CreateVocabularyTermRequest = z.object({
  term: z.string().trim().min(1).max(100),
  hint: z.string().trim().max(300).optional(),
});
export type CreateVocabularyTermRequest = z.infer<typeof CreateVocabularyTermRequest>;

/** The browser stops a recording after this long, so it always fits under `MAX_AUDIO_BASE64`. */
export const MAX_RECORDING_SECONDS = 300;

/** Five minutes of 16 kHz mono 16-bit WAV (about 9.6 MB), base64-encoded, with room to spare. */
export const MAX_AUDIO_BASE64 = 14_000_000;

/** `POST /api/voice/transcribe`: a 16 kHz mono WAV recording, base64-encoded. */
export const TranscribeRequest = z.object({ audio: z.string().min(1).max(MAX_AUDIO_BASE64) });
export type TranscribeRequest = z.infer<typeof TranscribeRequest>;

/** `POST /api/voice/polish`: text to clean up with Claude (it costs a little usage, so only on request). */
export const PolishRequest = z.object({ text: z.string().trim().min(1).max(20_000) });
export type PolishRequest = z.infer<typeof PolishRequest>;

export const Polished = z.object({ text: z.string() });
export type Polished = z.infer<typeof Polished>;

/** What was heard (`raw`) and a tidied version (fillers out, vocabulary spelled right, sentences capitalised). */
export const Transcript = z.object({ raw: z.string(), tidy: z.string() });
export type Transcript = z.infer<typeof Transcript>;
