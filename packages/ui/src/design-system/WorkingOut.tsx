import { type ReactNode, useState } from 'react';
import { ChevronDown, ChevronRight } from './icons.ts';

type Props = { summary: string; running?: boolean; defaultOpen?: boolean; children: ReactNode };

/**
 * Everything between a prompt and its answer, folded into one dimmed row.
 * Click (or Enter/Space) to expand. Shows a pulsing dot while the turn is running.
 */
export function WorkingOut({ summary, running = false, defaultOpen = false, children }: Props) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="text-muted-foreground" data-testid="working-out">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 py-0.5 text-sm text-inherit hover:text-foreground"
      >
        {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
        {running && <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-status-working" />}
        {summary}
      </button>
      {open && <div className="my-1 ml-1.5 flex flex-col gap-2 border-l-2 pl-3">{children}</div>}
    </div>
  );
}
