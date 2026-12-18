import { z } from 'zod';
import { SessionStatus } from './events.ts';

export const SessionKind = z.enum(['main', 'branch', 'temp', 'terminal', 'research']);
export type SessionKind = z.infer<typeof SessionKind>;

/** How a chat is shown: the workbench's chat, or the engine's own CLI in a terminal. Both are one conversation. */
export const SessionView = z.enum(['chat', 'terminal']);
export type SessionView = z.infer<typeof SessionView>;

export const Session = z.object({
  id: z.string(),
  engine: z.string(),
  engineSessionId: z.string().nullable(),
  title: z.string(),
  cwd: z.string(),
  status: SessionStatus,
  createdAt: z.string(),
  /** The node or session it sits under in the tree; null = Unsorted. */
  parentId: z.string().nullable(),
  /** A fork's history up to this seq is its parent's (read through, not copied); null for other sessions. */
  forkedFromSeq: z.number().int().nullable(),
  /** The git branch it works on, if it was started on one. */
  workItemId: z.string().nullable(),
  order: z.number().int(),
  /**
   * `main`: a Claude chat started on its own. `branch`: forked from the session it sits under, and kept.
   * `temp`: a throwaway fork (an aside). `terminal`: a shell, not Claude. `research`: started from an inbox item.
   */
  kind: SessionKind,
  /** Archived sessions (and their branches) leave the tree; nothing is deleted. */
  archivedAt: z.string().nullable(),
  /** A chat's view (always `chat` for a terminal node). Kept on the server, so every window shows the same one. */
  view: SessionView,
});
export type Session = z.infer<typeof Session>;
