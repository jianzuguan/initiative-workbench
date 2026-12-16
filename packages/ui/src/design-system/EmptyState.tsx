import type { ReactNode } from 'react';

/** Muted text when a panel has nothing to show. */
export function EmptyState({ children }: { children: ReactNode }) {
  return <p className="m-0 p-4 text-sm text-muted-foreground">{children}</p>;
}
