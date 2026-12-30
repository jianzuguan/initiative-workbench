import { z } from 'zod';
import { SessionView } from './domain.ts';

export const Health = z.object({
  ok: z.literal(true),
  version: z.string(),
  engine: z.string(),
  authMode: z.string(),
  /** The server's process id, so `pnpm workbench stop` stops the process that actually answers. */
  pid: z.number().int(),
  /** What shutting the server down would end: turns in progress and open shells. Missing from older servers. */
  activity: z.object({ chats: z.number().int(), terminals: z.number().int() }).optional(),
});
export type Health = z.infer<typeof Health>;

/**
 * Starts a chat or a terminal. Either in a node that holds none yet (`nodeId`), or in a new node named `title`, under
 * `parentId` or at the top level.
 */
export const CreateSessionRequest = z.union([
  z.strictObject({ nodeId: z.string(), view: SessionView.optional() }),
  z.strictObject({
    title: z.string().min(1).max(200),
    parentId: z.string().optional(),
    view: SessionView.optional(),
  }),
]);
export type CreateSessionRequest = z.infer<typeof CreateSessionRequest>;

/** Forks a session at its current point into a child node. `temporary`: a throwaway side question. */
export const BranchSessionRequest = z.object({
  title: z.string().trim().min(1).optional(),
  temporary: z.boolean().default(false),
  /**
   * Fork at an earlier turn: the seq of that turn's `final` event. The fork keeps the conversation up to
   * the end of that turn, like Claude Code's "Fork session from here". Omitted: fork at the latest point.
   */
  atSeq: z.number().int().positive().optional(),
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

/** Turns a chat into a terminal running Claude Code on the same conversation, or such a terminal into a chat. */
export const SetSessionViewRequest = z.object({ view: SessionView });
export type SetSessionViewRequest = z.infer<typeof SetSessionViewRequest>;
