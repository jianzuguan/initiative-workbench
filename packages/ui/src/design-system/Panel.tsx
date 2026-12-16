import type { ReactNode } from 'react';
import { cn } from './cn.ts';

type Props = {
  title?: string;
  actions?: ReactNode;
  children: ReactNode;
  testId?: string;
  /** Lay children out in a padded row instead of a column (e.g. the composer). */
  row?: boolean;
  /** With `row`: a strip of small controls above the row, such as prompt templates. */
  toolbar?: ReactNode;
};

/** A full-height surface with an optional title bar. Every workbench panel is one of these. */
export function Panel({ title, actions, children, testId, row = false, toolbar }: Props) {
  if (row && toolbar) {
    return (
      <section className="flex h-full flex-col gap-2 overflow-hidden bg-background p-3" data-testid={testId}>
        <div className="flex flex-none flex-wrap items-center gap-1">{toolbar}</div>
        <div className="flex min-h-0 flex-1 flex-row items-end gap-2">{children}</div>
      </section>
    );
  }
  return (
    <section
      className={cn('flex h-full flex-col overflow-hidden bg-background', row && 'flex-row items-end gap-2 p-3')}
      data-testid={testId}
    >
      {title !== undefined && (
        <header className="flex h-12 flex-none items-center justify-between border-b px-4">
          <h2 className="m-0 text-sm font-semibold">{title}</h2>
          {actions}
        </header>
      )}
      {children}
    </section>
  );
}
