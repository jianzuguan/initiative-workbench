import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api/http.ts';
import { ClaudeSignInBanner } from '../design-system/index.ts';
import { bannerState } from './banner-state.ts';

/**
 * Offers to sign in to Claude while it isn't signed in. The server runs Claude Code's own sign-in;
 * its progress comes back as `account` messages over the WebSocket, which refetch this.
 */
export function ClaudeSignIn() {
  const queryClient = useQueryClient();
  const account = useQuery({ queryKey: ['account'], queryFn: api.account });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  const act = async (request: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await request();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
      queryClient.invalidateQueries({ queryKey: ['account'] });
    }
  };

  const state = bannerState(account.data, problem);
  if (!state) return null;
  const canSignIn = account.data?.canSignIn ?? false;
  return (
    <ClaudeSignInBanner
      {...state}
      busy={busy}
      onSignIn={canSignIn ? () => act(api.signIn) : undefined}
      onCancel={canSignIn ? () => act(api.cancelSignIn) : undefined}
      onCode={(code) => act(() => api.signInCode(code))}
    />
  );
}
