import { randomUUID } from 'node:crypto';
import { CreateVocabularyTermRequest, MAX_AUDIO_BASE64, PolishRequest, TranscribeRequest } from '@iw/shared';
import { Hono } from 'hono';
import type { Db } from '../db/open.ts';
import { addVocabularyTerm, listVocabulary, removeVocabularyTerm } from '../store/vocabulary.ts';
import { cleanPolished, polishPrompt, polishSystemPrompt } from '../voice/polish.ts';
import { tidy, vocabularyPrompt } from '../voice/tidy.ts';
import { type Transcriber, VoiceUnavailable } from '../voice/whisper.ts';

export type VoiceDeps = {
  db: Db;
  transcribe: Transcriber;
  /** Claude, for the polished version: the engine's one-off `complete`. */
  complete: (system: string, prompt: string) => Promise<string>;
};

/** `/voice/transcribe` turns a recording into text; `/vocabulary` holds the words it should expect. */
export function voiceRoutes(deps: VoiceDeps): Hono {
  const api = new Hono();

  // Returns the text only: nothing is sent anywhere until you choose a version and send it yourself.
  api.post('/voice/transcribe', async (c) => {
    const body: unknown = await c.req.json().catch(() => undefined);
    const parsed = TranscribeRequest.safeParse(body);
    if (!parsed.success) {
      const audio = (body as { audio?: unknown } | undefined)?.audio;
      if (typeof audio === 'string' && audio.length > MAX_AUDIO_BASE64)
        return c.json({ error: 'The recording is too long: five minutes at most' }, 413);
      return c.json({ error: parsed.error.message }, 400);
    }
    const wav = Buffer.from(parsed.data.audio, 'base64');
    if (wav.subarray(0, 4).toString('latin1') !== 'RIFF')
      return c.json({ error: 'The recording must be a WAV file' }, 400);
    const terms = listVocabulary(deps.db).map((t) => t.term);
    try {
      const raw = await deps.transcribe(wav, vocabularyPrompt(terms));
      return c.json({ raw, tidy: tidy(raw, terms) });
    } catch (error) {
      if (error instanceof VoiceUnavailable) return c.json({ error: error.message }, 503);
      // whisper's own output is long; the UI shows short errors only, so the details go to the log.
      console.error('whisper failed:', error);
      const killed = (error as { killed?: boolean }).killed;
      return c.json(
        {
          error: killed
            ? 'Could not transcribe: whisper.cpp took too long'
            : 'Could not transcribe: see the server log',
        },
        502,
      );
    }
  });

  // Only on request, since each call uses a little of your Claude usage. Returns text only, like transcribe.
  api.post('/voice/polish', async (c) => {
    const parsed = PolishRequest.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ error: 'Nothing to polish, or too much at once' }, 400);
    const terms = listVocabulary(deps.db).map((t) => t.term);
    try {
      const text = cleanPolished(await deps.complete(polishSystemPrompt(terms), polishPrompt(parsed.data.text)));
      return text ? c.json({ text }) : c.json({ error: 'Claude returned nothing' }, 502);
    } catch (error) {
      console.error('polish failed:', error);
      return c.json({ error: 'Could not polish: see the server log' }, 502);
    }
  });

  api.get('/vocabulary', (c) => c.json(listVocabulary(deps.db)));

  api.post('/vocabulary', async (c) => {
    const parsed = CreateVocabularyTermRequest.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ error: parsed.error.message }, 400);
    const term = addVocabularyTerm(deps.db, {
      id: randomUUID(),
      term: parsed.data.term,
      hint: parsed.data.hint ?? null,
    });
    return term ? c.json(term, 201) : c.json({ error: 'That word is already in the vocabulary' }, 409);
  });

  api.delete('/vocabulary/:id', (c) =>
    removeVocabularyTerm(deps.db, c.req.param('id')) ? c.json({ removed: true }) : c.json({ error: 'Not found' }, 404),
  );

  return api;
}
