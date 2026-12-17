import { z } from 'zod';

export const Health = z.object({ ok: z.literal(true), version: z.string(), engine: z.string(), authMode: z.string() });
export type Health = z.infer<typeof Health>;

/** Placement is optional; the initiative is inferred from the group or feature. No placement = Unsorted. */
export const CreateSessionRequest = z.object({
  title: z.string().min(1).max(200),
  initiativeId: z.string().optional(),
  groupId: z.string().optional(),
  featureId: z.string().optional(),
  directionId: z.string().optional(),
  /** `terminal` opens a shell in the session's folder instead of a Claude session. */
  kind: z.enum(['main', 'terminal']).optional(),
});
export type CreateSessionRequest = z.infer<typeof CreateSessionRequest>;

/** Forks a session at its current point into a child node. `temporary`: a throwaway side question. */
export const BranchSessionRequest = z.object({
  title: z.string().trim().min(1).optional(),
  temporary: z.boolean().default(false),
});
export type BranchSessionRequest = z.input<typeof BranchSessionRequest>;

export const SendMessageRequest = z.object({ text: z.string().min(1) });
export type SendMessageRequest = z.infer<typeof SendMessageRequest>;

/**
 * Where a session's folder is in git right now. `branch` is the checked-out branch; `detachedAt`
 * is the short commit when HEAD is detached. Both null: the folder is not in a git repo.
 */
export const SessionGit = z.object({ branch: z.string().nullable(), detachedAt: z.string().nullable() });
export type SessionGit = z.infer<typeof SessionGit>;
