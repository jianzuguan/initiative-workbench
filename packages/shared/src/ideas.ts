import { z } from 'zod';

/** new: waiting for review; picked_up: being acted on; discarded: kept for the record. */
export const IdeaState = z.enum(['new', 'picked_up', 'discarded']);
export type IdeaState = z.infer<typeof IdeaState>;

/** A passing idea, captured quickly (typed or spoken) and reviewed later. */
export const Idea = z.object({
  id: z.string(),
  text: z.string(),
  rawTranscript: z.string().nullable(),
  source: z.enum(['voice', 'typed']),
  state: IdeaState,
  pickedUpBySessionId: z.string().nullable(),
  createdAt: z.string(),
  reviewedAt: z.string().nullable(),
});
export type Idea = z.infer<typeof Idea>;

/** The longest idea and the longest kept transcript, so the pop-up can warn before saving. */
export const IDEA_TEXT_MAX = 10_000;
export const RAW_TRANSCRIPT_MAX = 20_000;

const IdeaText = z.string().trim().min(1).max(IDEA_TEXT_MAX);

export const CreateIdeaRequest = z.object({
  text: IdeaText,
  /** What was heard, before cleanup, when the idea was spoken. */
  rawTranscript: z.string().max(RAW_TRANSCRIPT_MAX).optional(),
  source: z.enum(['voice', 'typed']).default('typed'),
});
export type CreateIdeaRequest = z.input<typeof CreateIdeaRequest>;

/** Edit the text, or review it: picked up, discarded, or back to new. */
export const UpdateIdeaRequest = z.object({ text: IdeaText.optional(), state: IdeaState.optional() });
export type UpdateIdeaRequest = z.infer<typeof UpdateIdeaRequest>;
