import type { ReactNode } from 'react';
import { cn } from './cn.ts';

type Props = {
  title?: string;
  actions?: ReactNode;
  children: ReactNode;
  testId?: string;
  /** Lay children out in a padded row instead of a column (e.g. the composer). */
  row?: boolean;
};

/** A full-height surface with an optional title bar. Every workbench panel is one of these. */
export function Panel({ title, actions, children, testId, row = false }: Props) {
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
