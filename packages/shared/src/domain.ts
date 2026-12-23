import { z } from 'zod';
import { SessionStatus } from './events.ts';

export const SessionKind = z.enum(['main', 'branch', 'temp', 'research']);
export type SessionKind = z.infer<typeof SessionKind>;

/** What a node holds: a Claude chat in the workbench, or a terminal (a shell, perhaps running Claude Code). */
export const SessionView = z.enum(['chat', 'terminal']);
export type SessionView = z.infer<typeof SessionView>;

/** The chat or terminal a node holds. It has the node's id, and takes its name and place from the node. */
export const Session = z.object({
  /** The id of the node that holds it. */
  id: z.string(),
  engine: z.string(),
  /**
   * The Claude Code session id: the chat's conversation, or the last one Claude Code ran in this terminal. It is what
   * lets a node turn from chat to terminal and back on one conversation. Null until there is one.
   */
  engineSessionId: z.string().nullable(),
  /** The node's name. */
  title: z.string(),
  cwd: z.string(),
  status: SessionStatus,
  createdAt: z.string(),
  /** The chat a fork was made from; null for other sessions. */
  forkedFromId: z.string().nullable(),
  /** A fork's history up to this seq is read from the chat it was made from, not copied; null for other sessions. */
  forkedFromSeq: z.number().int().nullable(),
  /** The git branch it works on, if it was started on one. */
  workItemId: z.string().nullable(),
  /**
   * `main`: started on its own. `branch`: forked from another chat, and kept. `temp`: a throwaway fork (an aside).
   * `research`: started from an inbox item.
   */
  kind: SessionKind,
  /** Set when its node is archived. */
  archivedAt: z.string().nullable(),
  view: SessionView,
  /** Whether it can be shown as a chat: false for a terminal Claude Code hasn't been used in yet. */
  hasConversation: z.boolean(),
});
export type Session = z.infer<typeof Session>;
