import { z } from 'zod';
import { Session } from './domain.ts';
import { StoredEvent } from './events.ts';

/** Client → server. `afterSeq` lets a reconnecting client catch up without gaps or duplicates. */
export const ClientMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('subscribe'), sessionId: z.string(), afterSeq: z.number().int().nonnegative() }),
  z.object({ type: z.literal('unsubscribe'), sessionId: z.string() }),
  /** Keystrokes for a terminal session's shell. */
  z.object({ type: z.literal('terminal_input'), sessionId: z.string(), data: z.string().max(65_536) }),
  z.object({
    type: z.literal('terminal_resize'),
    sessionId: z.string(),
    cols: z.number().int().min(2).max(1000),
    rows: z.number().int().min(2).max(1000),
  }),
]);
export type ClientMessage = z.infer<typeof ClientMessage>;

/**
 * Server → client. `event` is durable and ordered; `session` is a latest-state snapshot;
 * `tree` says the organization changed, so refetch `GET /api/tree`; `draft` is the text Claude is
 * typing right now (the whole block so far, not a delta; `''` clears it). Drafts are not stored.
 * `terminal_output` is a terminal's output; with `replay`, it is the whole recent screen history
 * (sent on subscribe), so the client clears its screen first.
 */
export const ServerMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('event'), event: StoredEvent }),
  z.object({ type: z.literal('session'), session: Session }),
  z.object({ type: z.literal('tree') }),
  /** The inbox changed: refetch `GET /api/inbox`. */
  z.object({ type: z.literal('inbox') }),
  /** The ideas changed: refetch `GET /api/ideas`. */
  z.object({ type: z.literal('ideas') }),
  /** Claude's sign-in changed (signed in, a sign-in link arrived, it failed): refetch `GET /api/account`. */
  z.object({ type: z.literal('account') }),
  z.object({ type: z.literal('draft'), sessionId: z.string(), text: z.string() }),
  z.object({ type: z.literal('terminal_output'), sessionId: z.string(), data: z.string(), replay: z.boolean() }),
  z.object({ type: z.literal('error'), message: z.string() }),
]);
export type ServerMessage = z.infer<typeof ServerMessage>;
