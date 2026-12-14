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
});
export type Session = z.infer<typeof Session>;
