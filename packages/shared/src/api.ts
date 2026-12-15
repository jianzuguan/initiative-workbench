import { z } from 'zod';

export const Health = z.object({ ok: z.literal(true), version: z.string(), engine: z.string(), authMode: z.string() });
export type Health = z.infer<typeof Health>;

/** Placement is optional; the initiative is inferred from the group or feature. No placement = Unsorted. */
export const CreateSessionRequest = z.object({
  title: z.string().min(1).max(200),
  initiativeId: z.string().optional(),
  groupId: z.string().optional(),
  featureId: z.string().optional(),
});
export type CreateSessionRequest = z.infer<typeof CreateSessionRequest>;

export const SendMessageRequest = z.object({ text: z.string().min(1) });
export type SendMessageRequest = z.infer<typeof SendMessageRequest>;
