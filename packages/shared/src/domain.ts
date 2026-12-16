import { z } from 'zod';
import { SessionStatus } from './events.ts';

export const SessionKind = z.enum(['main', 'branch', 'temp', 'terminal', 'research']);
export type SessionKind = z.infer<typeof SessionKind>;

export const Session = z.object({
  id: z.string(),
  engine: z.string(),
  engineSessionId: z.string().nullable(),
  title: z.string(),
  cwd: z.string(),
  status: SessionStatus,
  createdAt: z.string(),
  closedAt: z.string().nullable(),
  /** Where the session sits in the tree. All null = Unsorted. */
  initiativeId: z.string().nullable(),
  groupId: z.string().nullable(),
  featureId: z.string().nullable(),
  workItemId: z.string().nullable(),
  directionId: z.string().nullable(),
  order: z.number().int(),
  /**
   * `main`: a Claude session started on its own. `branch`: forked from `parentSessionId` and kept.
   * `temp`: a throwaway fork. `terminal`: a shell, not Claude.
   */
  kind: SessionKind,
  parentSessionId: z.string().nullable(),
  /** Archived sessions (and their branches) leave the tree; nothing is deleted. */
  archivedAt: z.string().nullable(),
});
export type Session = z.infer<typeof Session>;
