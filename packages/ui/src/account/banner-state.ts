import type { ClaudeAccount } from '@iw/shared';
import type { ClaudeSignInState } from '../design-system/index.ts';

/**
 * What the Claude sign-in strip shows, or null to hide it. A running sign-in shows even when
 * Claude is already signed in (signing in again as someone else); a failed one only until
 * Claude is signed in some other way, such as `claude` in a terminal.
 */
export function bannerState(account: ClaudeAccount | undefined, problem?: string): ClaudeSignInState | null {
  if (problem) return { state: 'failed', error: problem };
  if (!account) return null;
  const { login } = account;
  if (login.state === 'waiting') return { state: 'waiting', url: login.url };
  if (account.signedIn) return null;
  if (login.state === 'failed') return { state: 'failed', error: login.error };
  return { state: 'signed-out', note: account.note };
}
