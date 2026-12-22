import { ArrowUp, LoaderCircle, Square } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { Tooltip } from './Tooltip.tsx';
import { Button } from './ui/button.tsx';

type Props = {
  /** The message field: a `PromptBox.Input`. */
  children: ReactNode;
  /** Quiet controls on the left of the bar under the text, such as prompt templates. */
  start?: ReactNode;
  /** Controls on the right of that bar; the round send button goes last. */
  end?: ReactNode;
  /** Shown just above the card, such as a voice transcript to pick from. */
  above?: ReactNode;
  /** Shown just under the card, such as where the session works (`SessionPlace`). */
  below?: ReactNode;
  testId?: string;
};

/**
 * The prompt box, drawn like Orca's chat composer: a rounded card docked at the bottom of its
 * pane, with a borderless field that grows with its text and a bar of small controls under it,
 * ending in a round send button. The card's border never changes on focus, so it doesn't flash.
 */
export function PromptBox({ children, start, end, above, below, testId }: Props) {
  return (
    <section
      className="flex h-full flex-col justify-end gap-1.5 overflow-hidden bg-background px-4 pt-2 pb-4"
      data-testid={testId}
    >
      {above && <div className="mx-auto flex w-full max-w-3xl flex-none flex-col gap-1.5">{above}</div>}
      <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-col rounded-xl border border-foreground/10 bg-foreground/[0.04] p-1.5 shadow-xs">
        {children}
        <div className="flex flex-none flex-wrap items-center gap-2 pt-0.5">
          <div className="flex min-w-0 flex-wrap items-center gap-0.5 text-muted-foreground">{start}</div>
          <div className="ml-auto flex flex-none items-center gap-1.5">{end}</div>
        </div>
      </div>
      {below && <div className="mx-auto flex w-full max-w-3xl flex-none px-2">{below}</div>}
    </section>
  );
}

/** The field inside a PromptBox: no border or ring of its own; it grows with its text, then scrolls. */
function Input(props: Omit<ComponentProps<'textarea'>, 'className'>) {
  return (
    <textarea
      className="field-sizing-content min-h-12 w-full flex-1 resize-none overflow-y-auto border-0 bg-transparent px-2 py-1 text-sm text-foreground outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50"
      {...props}
    />
  );
}

/**
 * The round button at the end of the bar. `send` is an arrow in the primary colour (neutral grey
 * while there's nothing to send); `stop` is a filled square, shown while a turn runs and the box is empty.
 */
function Action({
  action,
  busy = false,
  ...props
}: Omit<ComponentProps<'button'>, 'className' | 'children' | 'type'> & { action: 'send' | 'stop'; busy?: boolean }) {
  const label = action === 'send' ? 'Send' : 'Stop';
  return (
    <Tooltip hint={label}>
      <Button
        type="button"
        variant={action === 'send' ? 'default' : 'secondary'}
        size="icon-sm"
        aria-label={label}
        className="rounded-full disabled:bg-foreground/12 disabled:text-muted-foreground disabled:opacity-100"
        {...props}
      >
        {busy ? (
          <LoaderCircle className="size-4 animate-spin" />
        ) : action === 'send' ? (
          <ArrowUp className="size-4" />
        ) : (
          <Square className="size-3.5 fill-current" />
        )}
      </Button>
    </Tooltip>
  );
}

PromptBox.Input = Input;
PromptBox.Action = Action;
