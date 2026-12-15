import { z } from 'zod';
import { SessionStatus } from './events.ts';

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
  order: z.number().int(),
});
export type Session = z.infer<typeof Session>;
