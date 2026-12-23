import { z } from 'zod';

/** Session lifecycle as shown in the UI. */
export const SessionStatus = z.enum([
  'idle',
  'working',
  'needs_input',
  'ready_for_review',
  'done',
  'failed',
  'stopped',
]);
export type SessionStatus = z.infer<typeof SessionStatus>;

/**
 * Normalized engine events: the contract between any engine adapter and the
 * rest of the app. Adapter-specific raw messages never cross this line.
 */
export const EngineEventBody = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('status'),
    status: z.enum(['starting', 'idle', 'running', 'requires_action', 'stopped']),
  }),
  z.object({ type: z.literal('user_message'), text: z.string() }),
  z.object({ type: z.literal('text'), messageId: z.string(), text: z.string(), fromSubagent: z.boolean() }),
  z.object({ type: z.literal('thinking'), messageId: z.string(), text: z.string() }),
  z.object({
    type: z.literal('tool_call'),
    toolUseId: z.string(),
    name: z.string(),
    input: z.unknown(),
    fromSubagent: z.boolean(),
  }),
  z.object({ type: z.literal('tool_result'), toolUseId: z.string(), output: z.unknown(), isError: z.boolean() }),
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
  z.object({
    type: z.literal('final'),
    result: z.enum(['success', 'error', 'interrupted']),
    costUsd: z.number().optional(),
    durationMs: z.number().optional(),
  }),
  z.object({ type: z.literal('error'), code: z.string(), message: z.string(), retryable: z.boolean() }),
  /**
   * How full the conversation's context window is, reported after each turn: `usedTokens` out of
   * `maxTokens` (the window Claude Code measures against, which may be its compaction window).
   */
  z.object({ type: z.literal('context'), usedTokens: z.number(), maxTokens: z.number() }),
  z.object({ type: z.literal('meta'), kind: z.string(), data: z.unknown() }),
]);
export type EngineEventBody = z.infer<typeof EngineEventBody>;
export type EngineEventType = EngineEventBody['type'];

/** An event after the server has stored it: it now has a per-session sequence number. */
export const StoredEvent = z.object({
  sessionId: z.string(),
  seq: z.number().int().positive(),
  createdAt: z.string(),
  body: EngineEventBody,
});
export type StoredEvent = z.infer<typeof StoredEvent>;
