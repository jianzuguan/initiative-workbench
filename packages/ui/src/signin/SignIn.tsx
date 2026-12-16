import { useState } from 'react';
import { api } from '../api/http.ts';
import { forgetToken, SignInNeeded, saveToken, tokenProblem } from '../api/token.ts';
import { Button, Icons, SignInCard, TextInput } from '../design-system/index.ts';

/** Asks for the server token, checks it against the server, and keeps it in this browser. */
export function SignIn({ onSignedIn }: { onSignedIn(): void }) {
  const [token, setToken] = useState('');
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const invalid = tokenProblem(token);
    if (invalid) return setProblem(invalid);
    if (!saveToken(token.trim())) return setProblem("This browser won't keep the token: allow site data for this page");
    setBusy(true);
    try {
      await api.health();
      onSignedIn();
    } catch (error) {
      const refused = error instanceof SignInNeeded;
      // Keep the token through a network blip; only a refusal means it's wrong.
      if (refused) forgetToken();
      setProblem(refused ? "That token didn't work" : 'Could not reach the server');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SignInCard server={window.location.host} problem={problem} onSubmit={submit}>
      <TextInput
        aria-label="Server token"
        type="password"
        autoComplete="current-password"
        placeholder="Server token"
        autoFocus
        value={token}
        onChange={(event) => setToken(event.target.value)}
      />
      <Button variant="primary" type="submit" disabled={busy}>
        <Icons.SignIn size={14} />
        Sign in
      </Button>
    </SignInCard>
  );
}
