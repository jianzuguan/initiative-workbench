import { type ClaudeAccount, ClaudeLoginCodeRequest } from '@iw/shared';
import { Hono } from 'hono';
import type { EngineAccount } from '../engines/types.ts';

const NO_SIGN_IN = 'This server does not sign in to Claude from the app';

/**
 * Claude's sign-in. The server starts without one; these routes say whether Claude Code is
 * signed in and drive Claude Code's own `claude auth login`, so the login stays with Claude Code.
 */
export function accountRoutes(deps: { account: EngineAccount }): Hono {
  const api = new Hono();
  const { login } = deps.account;

  api.get('/account', async (c) => {
    const status = await deps.account.status();
    const body: ClaudeAccount = { ...status, canSignIn: login !== null, login: login?.state() ?? { state: 'idle' } };
    return c.json(body);
  });

  api.post('/account/login', (c) => {
    if (!login) return c.json({ error: NO_SIGN_IN }, 409);
    login.start();
    return c.json(login.state());
  });

  api.post('/account/login/code', async (c) => {
    if (!login) return c.json({ error: NO_SIGN_IN }, 409);
    const parsed = ClaudeLoginCodeRequest.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ error: 'Paste the code from the Claude page' }, 400);
    if (!login.sendCode(parsed.data.code)) return c.json({ error: 'No sign-in is waiting for a code' }, 409);
    return c.json({ sent: true });
  });

  api.post('/account/login/cancel', (c) => {
    if (!login) return c.json({ error: NO_SIGN_IN }, 409);
    login.cancel();
    return c.json(login.state());
  });

  return api;
}
