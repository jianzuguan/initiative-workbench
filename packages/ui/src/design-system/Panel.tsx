import type { ReactNode } from 'react';

type Props = {
  title?: string;
  actions?: ReactNode;
  children: ReactNode;
  testId?: string;
};

/** A full-height surface with an optional title bar. Every workbench panel is one of these. */
export function Panel({ title, actions, children, testId }: Props) {
  return (
    <section className="flex h-full flex-col overflow-hidden bg-background" data-testid={testId}>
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
