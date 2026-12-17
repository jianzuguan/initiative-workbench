import { z } from 'zod';

/**
 * Where an in-app Claude sign-in is: `waiting` while Claude Code's own `claude auth login` runs
 * (`url` is the sign-in link once Claude Code has printed it), `failed` after it ended without
 * signing in. The app never sees the login itself: Claude Code keeps it.
 */
export const ClaudeLogin = z.discriminatedUnion('state', [
  z.object({ state: z.literal('idle') }),
  z.object({ state: z.literal('waiting'), url: z.string().url().nullable() }),
  z.object({ state: z.literal('failed'), error: z.string() }),
]);
export type ClaudeLogin = z.infer<typeof ClaudeLogin>;

/** Whether Claude Code on the server's machine is signed in, and any sign-in in progress. */
export const ClaudeAccount = z.object({
  signedIn: z.boolean(),
  /** How Claude Code is signed in, as `claude auth status` names it (e.g. `claude.ai`, `none`). */
  method: z.string(),
  email: z.string().nullable(),
  /** The app can start a claude.ai sign-in (subscription mode with the real engine). */
  canSignIn: z.boolean(),
  /** Why the status is unknown or what to do instead of signing in here, in one sentence. */
  note: z.string().nullable(),
  login: ClaudeLogin,
});
export type ClaudeAccount = z.infer<typeof ClaudeAccount>;

/** The code claude.ai shows when the browser can't hand the sign-in back to the server by itself. */
export const ClaudeLoginCodeRequest = z.object({ code: z.string().trim().min(1).max(2000) });
export type ClaudeLoginCodeRequest = z.infer<typeof ClaudeLoginCodeRequest>;
