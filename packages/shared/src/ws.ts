import { z } from 'zod';
import { Session } from './domain.ts';
import { StoredEvent } from './events.ts';

/** Client → server. `afterSeq` lets a reconnecting client catch up without gaps or duplicates. */
export const ClientMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('subscribe'), sessionId: z.string(), afterSeq: z.number().int().nonnegative() }),
  z.object({ type: z.literal('unsubscribe'), sessionId: z.string() }),
]);
export type ClientMessage = z.infer<typeof ClientMessage>;

/**
 * Server → client. `event` is durable and ordered; `session` is a latest-state snapshot;
 * `tree` says the organization changed, so refetch `GET /api/tree`; `draft` is the text Claude is
 * typing right now (the whole block so far, not a delta; `''` clears it). Drafts are not stored.
 */
export const ServerMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('event'), event: StoredEvent }),
  z.object({ type: z.literal('session'), session: Session }),
  z.object({ type: z.literal('tree') }),
  z.object({ type: z.literal('draft'), sessionId: z.string(), text: z.string() }),
  z.object({ type: z.literal('error'), message: z.string() }),
]);
export type ServerMessage = z.infer<typeof ServerMessage>;
