import { ExternalLink, KeyRound, LoaderCircle } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Button } from './Button.tsx';
import { TextInput } from './TextInput.tsx';

export type ClaudeSignInState =
  /** Not signed in; `onSignIn` is offered when the app can sign in. */
  | { state: 'signed-out'; note?: string | null }
  /** Claude Code's sign-in is running; `url` once it has printed the link. */
  | { state: 'waiting'; url: string | null }
  | { state: 'failed'; error: string };

type Props = ClaudeSignInState & {
  onSignIn?(): void;
  onCancel?(): void;
  onCode?(code: string): void;
  /** A request is on its way: buttons wait. */
  busy?: boolean;
};

/**
 * A slim strip under the top bar while Claude isn't signed in. The rest of the workbench (the
 * tree, terminals) works without it; Claude sessions need it. Signing in runs Claude Code's own
 * sign-in: this shows its link and takes the code claude.ai shows when the browser is elsewhere.
 */
export function ClaudeSignInBanner(props: Props) {
  const [code, setCode] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (code.trim()) props.onCode?.(code.trim());
  };
  return (
    <div
      className="flex flex-wrap items-center gap-2 border-b border-border bg-muted px-3 py-1.5 text-sm"
      data-testid="claude-sign-in"
      role="status"
    >
      <KeyRound size={14} className="shrink-0 text-muted-foreground" />
      {props.state === 'signed-out' && (
        <>
          <span className="flex-1">
            {props.note ?? "Claude isn't signed in. Sessions need it; the tree and terminals work without it."}
          </span>
          {props.onSignIn && (
            <Button variant="primary" size="xs" disabled={props.busy} onClick={props.onSignIn}>
              Sign in to Claude
            </Button>
          )}
        </>
      )}
      {props.state === 'waiting' && props.url === null && (
        <>
          <LoaderCircle size={14} className="animate-spin text-muted-foreground" />
          <span className="flex-1">Starting Claude Code's sign-in…</span>
        </>
      )}
      {props.state === 'waiting' && props.url !== null && (
        <>
          <span>
            <a
              href={props.url}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex items-center gap-1 font-medium text-foreground underline underline-offset-2"
            >
              Open the Claude sign-in page
              <ExternalLink size={12} />
            </a>
            . If it shows a code, paste it here:
          </span>
          <form className="flex flex-1 items-center gap-2" onSubmit={submit}>
            <TextInput
              aria-label="Code from Claude"
              placeholder="Code from Claude"
              autoComplete="off"
              spellCheck={false}
              value={code}
              onChange={(event) => setCode(event.target.value)}
            />
            <Button variant="primary" size="xs" type="submit" disabled={props.busy || !code.trim()}>
              Finish sign-in
            </Button>
          </form>
        </>
      )}
      {props.state === 'failed' && (
        <>
          <span role="alert" className="flex-1 text-destructive">
            {props.error}
          </span>
          {props.onSignIn && (
            <Button variant="primary" size="xs" disabled={props.busy} onClick={props.onSignIn}>
              Try again
            </Button>
          )}
        </>
      )}
      {props.state !== 'signed-out' && props.onCancel && (
        <Button variant="ghost" size="xs" disabled={props.busy} onClick={props.onCancel}>
          {props.state === 'failed' ? 'Dismiss' : 'Cancel'}
        </Button>
      )}
    </div>
  );
}
