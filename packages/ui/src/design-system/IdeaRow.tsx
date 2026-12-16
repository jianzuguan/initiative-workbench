import type { ReactNode } from 'react';
import { cn } from './cn.ts';

/** One captured idea in a list: its text, when, and the ways to review it. Dimmed once reviewed. */
export function IdeaRow({
  text,
  when,
  note,
  dimmed = false,
  actions,
}: {
  text: string;
  when: string;
  /** Such as "spoken" or "picked up". */
  note?: string;
  dimmed?: boolean;
  actions: ReactNode;
}) {
  return (
    <div
      className={cn('flex flex-col gap-1 rounded-md border border-border px-3 py-2 text-sm', dimmed && 'opacity-60')}
      data-testid="idea"
    >
      <p className="m-0 break-words whitespace-pre-wrap">{text}</p>
      <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        <span>{when}</span>
        {note && <span>· {note}</span>}
        <span className="flex-1" />
        {actions}
      </div>
    </div>
  );
}
