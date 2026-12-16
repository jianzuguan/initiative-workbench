import { z } from 'zod';

export const InboxItemType = z.enum(['question', 'permission', 'error', 'review']);
export type InboxItemType = z.infer<typeof InboxItemType>;

/** What a card needs to show and answer. `requestId` is the engine's pending request. */
export const InboxPayload = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('question'),
    requestId: z.string(),
    questions: z.array(z.object({ question: z.string(), options: z.array(z.string()) })),
  }),
  z.object({
    type: z.literal('permission'),
    requestId: z.string(),
    toolName: z.string(),
    input: z.unknown(),
    reason: z.string().optional(),
  }),
  z.object({ type: z.literal('error'), code: z.string(), message: z.string() }),
  z.object({ type: z.literal('review') }),
]);
export type InboxPayload = z.infer<typeof InboxPayload>;

/**
 * Something waiting for you: a question or permission request from a running session (it is
 * blocked until answered), an error, or a finished turn to review. Snoozed items come back
 * when `snoozedUntil` passes.
 */
export const InboxItem = z.object({
  id: z.string(),
  sessionId: z.string(),
  type: InboxItemType,
  summary: z.string(),
  payload: InboxPayload,
  state: z.enum(['open', 'snoozed', 'done']),
  snoozedUntil: z.string().nullable(),
  createdAt: z.string(),
  /**
   * A side session started to research this item. `answered` once a turn finishes with text;
   * `stopped` if it ended without one (then it can be researched again).
   */
  research: z
    .object({
      sessionId: z.string(),
      title: z.string(),
      state: z.enum(['working', 'answered', 'stopped']),
      answer: z.string().nullable(),
    })
    .nullable(),
});
export type InboxItem = z.infer<typeof InboxItem>;

export const AnswerRequest = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('permission'),
    decision: z.enum(['allow', 'deny']),
    message: z.string().max(2000).optional(),
    /** Allow, and apply Claude Code's suggested rule so it isn't asked again. */
    remember: z.boolean().optional(),
  }),
  z.object({ kind: z.literal('question'), answers: z.record(z.string(), z.string()) }),
]);
export type AnswerRequest = z.infer<typeof AnswerRequest>;

export const SnoozeRequest = z.object({
  minutes: z
    .number()
    .int()
    .min(1)
    .max(7 * 24 * 60),
});
export type SnoozeRequest = z.infer<typeof SnoozeRequest>;
