import type { FormEvent, ReactNode } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card.tsx';

/**
 * The page shown when the server needs its token: a centred card with a title, a line on where the
 * token comes from, the form's fields and buttons (`children`), and why the last try failed.
 */
export function SignInCard({
  server,
  problem,
  onSubmit,
  children,
}: {
  /** The server's address, so it's clear which machine is asking. */
  server: string;
  problem?: string;
  onSubmit(): void;
  children: ReactNode;
}) {
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit();
  };
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <Card className="w-full max-w-sm gap-4">
        <CardHeader>
          <CardTitle>Sign in to {server}</CardTitle>
          <CardDescription>
            Paste the server token: IW_SERVER_TOKEN in the env file on the machine running the server.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form className="flex flex-col gap-2" onSubmit={submit}>
            {children}
            {problem && (
              <p role="alert" className="m-0 text-sm text-destructive">
                {problem}
              </p>
            )}
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
